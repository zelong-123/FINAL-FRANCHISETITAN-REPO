import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FaArrowDownWideShort,
  FaArrowTrendUp,
  FaArrowUpWideShort,
  FaBoxesStacked,
  FaCalendarDays,
  FaCalendarXmark,
  FaChartLine,
  FaChevronDown,
  FaChevronLeft,
  FaChevronRight,
  FaClockRotateLeft,
  FaGear,
  FaMapLocationDot,
  FaTriangleExclamation,
  FaXmark,
} from 'react-icons/fa6';
import { useNavigate } from 'react-router-dom';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import useForecastLiveRefresh from '../lib/useForecastLiveRefresh';
import { formatNumber } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { EmptyState, Field, Modal, Notice } from '../components/ApiUi';
import UsageChart from '../components/forecast/UsageChart';
import LeftOutDays from '../components/forecast/LeftOutDays';
import { mondayOf, plainNumber, quantity, shortDate } from '../components/forecast/format';
import MetricStrip from '../components/redesign/MetricStrip';
import { Button, PageTitle, Pager, PageTurn, usePaged } from '../components/redesign/ui';
import { SkeletonShape } from '../components/SkeletonView';
import { ESTIMATE, ESTIMATE_DETAIL, FORECAST_SETTINGS } from '../lib/skeletonSamples';
import BranchCombobox from '../components/BranchCombobox';
import { ClearButton } from '../components/Clearable';

// Estimated Requirement, daily model. Descriptive = what happened; Predictive = what to order. Estimates are
// statistical and rule-based (WMA / SES / Croston on past usage), never AI, and never create an order.

const NOTE = 'Estimates are based on past usage to support decisions. They are not guarantees.';
const ALL_BRANCHES = '__all';
const HORIZONS = [{ value: 7, label: '1 week' }, { value: 14, label: '2 weeks' }, { value: 30, label: '1 month' }];

const STATUS_LABEL = { low_cover: 'Low cover', normal: 'Normal', overstocked: 'Overstocked', no_estimate: 'No estimate' };
const STATUS_ORDER = { low_cover: 0, normal: 1, overstocked: 2, no_estimate: 3 };
const PATTERN_LABEL = { smooth: 'Smooth', erratic: 'Erratic', intermittent: 'Intermittent', lumpy: 'Lumpy' };

const TABLE_WRAP = 'table-wrap overflow-x-auto';
const TABLE_PAGE_SIZE = 8;
const TABLE = 'er-table w-full [border-collapse:collapse] text-[14px] [&_thead_th]:text-left [&_thead_th]:p-[11px_16px] [&_thead_th]:text-muted [&_thead_th]:font-[700] [&_thead_th]:text-[11.5px] [&_thead_th]:tracking-[.06em] [&_thead_th]:uppercase [&_thead_th]:border-b [&_thead_th]:border-b-line [&_thead_th]:whitespace-nowrap [&_.er-th-right]:text-right [&_tbody_td]:p-[12px_16px] [&_tbody_td]:border-b [&_tbody_td]:border-b-line [&_tbody_td]:text-text-secondary [&_tbody_td]:[vertical-align:middle] [&_td_strong]:text-text [&_td_strong]:font-[600] [&_td_strong]:text-[length:inherit] [&_td_strong]:leading-[inherit] [&_td_b]:text-[length:inherit] [&_td_b]:leading-[inherit]';
const TONE = { low_cover: 'text-danger-text', normal: 'text-success-text', overstocked: 'text-[color:var(--warning-text)]', no_estimate: 'text-muted' };
const FILTER = 'filter-box flex-none flex items-center gap-2 min-h-[40px] pl-[12px] pr-[8px] rounded-[10px] border border-input-line bg-input-bg text-muted text-[13.5px]';
const SELECT = 'flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] font-medium outline-none cursor-pointer [&>option]:bg-panel [&>option]:text-text';
const GHOST = 'ghost-button later:min-h-[38px] inline-flex items-center justify-center later:gap-[7px] later:p-[0_14px] border later:border-line-strong later:rounded-[10px] later:text-text-secondary later:[background:transparent] later:text-[13px] later:font-[650] later:[transition:color_.16s_ease,_background_.16s_ease,_border-color_.16s_ease] later:[&:hover:not(:disabled)]:text-text later:[&:hover:not(:disabled)]:border-accent later:[&:hover:not(:disabled)]:[background:var(--hover)] focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px]';
const PRIMARY = 'primary-button [-webkit-tap-highlight-color:transparent] min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent rounded-[12px] text-[#fff] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))] [box-shadow:0_12px_28px_color-mix(in_srgb,_var(--accent)_20%,_transparent)] text-[12px] font-[760] tracking-[.01em] [transition:transform_.18s_ease,_box-shadow_.18s_ease,_filter_.18s_ease] [&:hover:not(:disabled)]:[transform:translateY(-2px)] disabled:opacity-60';

function SortHeader({ label, sortKey, sort, onSort, align = 'left', sub }) {
  const active = sort.key === sortKey;
  const Icon = active && sort.dir === 'desc' ? FaArrowDownWideShort : FaArrowUpWideShort;
  return (
    <th className={align === 'right' ? 'er-th-right' : undefined}>
      <button
        type="button"
        className={`inline-flex items-center gap-[5px] [background:none] border-0 p-0 text-[color:inherit] later:[font-family:inherit] text-[12px] font-[700] tracking-[.05em] uppercase [line-height:inherit] cursor-pointer [&_svg]:opacity-[.35] [&_svg]:text-[11px] [&.is-active]:text-text-secondary [&.is-active_svg]:opacity-[1] [&.is-active_svg]:text-accent-text later:hover:text-text ${active ? ' is-active' : ''}`}
        onClick={() => onSort(sortKey)}
        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        {label}
        <Icon aria-hidden="true" />
      </button>
      {sub && <small className="block mt-[2px] text-muted text-[11px] font-[600] normal-case tracking-normal">{sub}</small>}
    </th>
  );
}

function TrendText({ trend }) {
  if (!trend || trend.direction === 'insufficient') return <span className="text-muted text-[13px]">Not enough history</span>;
  if (trend.direction === 'flat') return <span>Flat</span>;
  const pct = formatNumber(Math.abs(trend.change_percent ?? 0), 0);
  return <span className={trend.direction === 'up' ? 'er-trend-rising font-[600]' : 'er-trend-falling font-[600]'}>{trend.direction === 'up' ? `Up ${pct}%` : `Down ${pct}%`}</span>;
}

/** One of the lists under the chart, closed until asked for. `count`: what is inside, so it need not be opened to know. */
function Fold({ title, count, start = false, children }) {
  const [open, setOpen] = useState(start);
  return (
    <section className="border-t border-line first:border-t-0">
      <h3 className="m-0">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ui-focus w-full flex items-center gap-[10px] min-h-[44px] px-[16px] border-0 bg-transparent text-left text-[13.5px] font-medium text-text cursor-pointer transition-colors hover:bg-hover">
          {title}{count !== undefined && <span className="text-[13px] font-normal text-muted tabular-nums">{count}</span>}
          <FaChevronDown aria-hidden="true" className={`ml-auto text-[11px] text-muted transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      <div className={`fc-step ${open ? 'is-open' : ''}`}><div aria-hidden={!open}><div className="p-[2px_16px_16px]">{children}</div></div></div>
    </section>
  );
}

function MethodCell({ item }) {
  if (!item.ready) return <span className="text-muted text-[13px]">{item.not_ready_reason || 'No estimate'}</span>;
  return (
    <span className="inline-flex flex-col">
      <strong>{item.method_label}</strong>
      <small className="text-muted text-[12.5px]">{PATTERN_LABEL[item.pattern]}{item.low_confidence && <span className="text-[color:var(--warning-text)]">, low confidence</span>}</small>
    </span>
  );
}

/** The item's main figures, small and in one line under its name. */
function Figures({ items }) {
  return (
    <dl className="m-0 flex flex-wrap gap-x-[22px] gap-y-[4px]">
      {items.map((x) => (
        <div key={x.label} className="inline-flex items-baseline gap-[7px]">
          <dt className="text-[13px] text-muted">{x.label}</dt>
          <dd className={`m-0 text-[14.5px] font-[650] tabular-nums ${x.tone ?? 'text-text'}`}>{x.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function OneOffExclude({ locationId, item, day, onDone }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(`One-off event (${day.flag === 'spike' ? 'spike' : 'dip'} on ${shortDate(day.date)})`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) return <button type="button" className={GHOST} onClick={() => setOpen(true)}>Exclude its week</button>;
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/estimated-requirement/exclusions', { location_id: locationId, material_id: item.material_id, week_start: mondayOf(day.date), reason: reason.trim() });
      setOpen(false);
      onDone();
    } catch (requestError) {
      setError(firstValidationMessage(requestError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="grid gap-[8px] min-w-[300px] p-[12px] rounded-[12px] border border-line [background:var(--surface-subtle)]" onSubmit={submit}>
      <label htmlFor={`exclude-reason-${day.date}`} className="text-text-secondary text-[11px] font-[700] tracking-[.06em] uppercase">
        Reason for leaving out the week of {shortDate(mondayOf(day.date))}
      </label>
      <div className="flex flex-wrap gap-[8px] items-center">
        <input
          id={`exclude-reason-${day.date}`}
          type="text"
          value={reason}
          required
          minLength={3}
          maxLength={500}
          placeholder="e.g. One-off event, store closed early"
          className="flex-[1_1_220px] min-w-0 h-[38px] p-[0_12px]! border! border-line-strong! rounded-[10px]! [background:var(--panel)]! text-text! text-[13px]! focus:outline-none focus:border-[color:var(--accent)]! focus:[box-shadow:0_0_0_3px_color-mix(in_srgb,_var(--accent)_18%,_transparent)]"
          onChange={(event) => setReason(event.target.value)}
        />
        <button type="submit" className={`${PRIMARY} min-h-[38px]! rounded-[10px]!`} disabled={busy || reason.trim().length < 3}>{busy ? 'Excluding…' : 'Exclude'}</button>
        <button type="button" className={`${GHOST} min-h-[38px]!`} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <small className="text-muted text-[13px] leading-[1.5]">The whole week (Mon–Sun) is left out of this item's estimate. You can restore it later.</small>
      {error && <small className="block text-danger-text">{error}</small>}
    </form>
  );
}

const PATTERN_TEXT = { smooth: 'smooth', erratic: 'erratic', intermittent: 'intermittent', lumpy: 'lumpy' };

/**
 * The selected item's detail, directly under the table (no modal). Another item slides in from the side it
 * was asked from, once its data is here; a new horizon or dips mode and the page's live refresh change it in place.
 */
function ItemDetailPanel({ locationId, materialId, horizon, dips, view, canExclude, liveTick, panelRef, side, onClose, onChanged, onView, nav = null }) {
  const remote = useRemote(
    () => api.get('/estimated-requirement/detail', { location_id: locationId || undefined, material_id: materialId, horizon, dips }),
    [locationId, materialId, horizon, dips],
  );
  useEffect(() => {
    if (liveTick) void remote.reload({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveTick]);
  const [weekly, setWeekly] = useState(false); // the forecast line by day of the week; kept while going through the items
  const loadedDetail = remote.data?.data;
  const first = remote.loading && !loadedDetail;
  const changing = remote.loading && loadedDetail && loadedDetail.item?.material_id !== materialId;
  const detail = loadedDetail ?? (first ? ESTIMATE_DETAIL : undefined);
  const item = detail?.item;
  const predictive = view === 'predictive';
  const resolvedLocation = detail?.location?.id ?? locationId;
  const afterExclude = () => { void remote.reload({ silent: true }); onChanged?.(); };
  const title = item && !first ? `${item.name}${item.variant ? ` · ${item.variant}` : ''}` : nav?.currentName ?? 'Loading…';
  const NAV_BUTTON = 'group/nav inline-flex! items-center! gap-[8px]! h-[36px]! min-h-0! px-[13px]! border! border-line! rounded-[9px]! bg-transparent! text-text! text-[13.5px]! font-[600]! cursor-pointer transition-colors hover:border-line-strong! hover:bg-hover! disabled:opacity-35 disabled:cursor-not-allowed';
  const ARROW = 'w-[11px] h-[11px] transition-transform duration-200';

  const figures = !item ? [] : predictive ? [
    { label: 'On hand', value: quantity(item.on_hand, item) },
    { label: 'On order', value: quantity(item.on_order, item) },
    { label: 'Days of cover', value: item.ready && item.days_of_cover !== null ? formatNumber(item.days_of_cover, 1) : '—', tone: TONE[item.status] },
    ...(item.ready && Number(item.on_order) > 0 && item.days_on_hand !== null ? [{ label: 'On hand only', value: `${formatNumber(item.days_on_hand, 1)} days` }] : []),
    { label: `Need, ${horizon} days`, value: item.ready ? quantity(item.estimated_need, item) : '—' },
    { label: 'Suggested reorder', value: item.ready ? quantity(item.suggested_reorder ?? 0, item) : '—', tone: 'text-accent-text' },
  ] : [
    { label: 'On hand', value: quantity(item.on_hand, item) },
    { label: 'Average daily use', value: quantity(item.avg_daily_use, item) },
    { label: 'Last 7 days', value: quantity(item.last_7_days, item) },
    { label: 'Trend', value: <TrendText trend={item.trend} /> },
    { label: 'Last counted', value: item.days_since_count === null || item.days_since_count === undefined ? 'Never' : item.days_since_count === 0 ? 'Today' : `${item.days_since_count} day${item.days_since_count === 1 ? '' : 's'} ago`, tone: item.count_stale ? 'text-[color:var(--warning-text)]' : undefined },
  ];
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label={item ? `Detail for ${title}` : 'Item detail'}
      aria-busy={Boolean(changing)}
      className="p-[16px_20px_20px] [background:var(--panel)] border border-line rounded-[10px] [scroll-margin-top:84px] focus:[outline:none] animate-card-rise motion-reduce:animate-none!"
    >
      <header className="flex flex-wrap items-center justify-between gap-[10px] mb-[14px]">
        {nav ? (
          <div className="flex items-center gap-[10px]">
            <button type="button" className={NAV_BUTTON} disabled={!nav.onPrev} onClick={nav.onPrev} title={nav.prevName ? `Previous: ${nav.prevName}` : undefined}>
              <FaChevronLeft aria-hidden="true" className={`${ARROW} group-enabled/nav:group-hover/nav:-translate-x-[3px]`} />Back
            </button>
            <span className="min-w-[64px] text-center text-text-secondary text-[13.5px] font-[600] tabular-nums">{nav.index + 1} of {nav.total}</span>
            <button type="button" className={NAV_BUTTON} disabled={!nav.onNext} onClick={nav.onNext} title={nav.nextName ? `Next: ${nav.nextName}` : undefined}>
              Next<FaChevronRight aria-hidden="true" className={`${ARROW} group-enabled/nav:group-hover/nav:translate-x-[3px]`} />
            </button>
          </div>
        ) : <span />}
        <button type="button" className="inline-grid place-items-center w-[36px] h-[36px] flex-none border border-transparent rounded-[10px] [background:transparent] text-text-secondary cursor-pointer hover:text-text hover:[background:var(--hover)] hover:border-line focus-visible:[outline:2px_solid_var(--accent)]" aria-label="Close the item detail" onClick={onClose}>
          <FaXmark aria-hidden="true" />
        </button>
      </header>
      {remote.error && !detail ? <Notice type="error" inline>{remote.error}</Notice> : (
        <div className={`overflow-x-clip transition-opacity duration-200 ${changing ? 'opacity-40' : ''}`}>
        <div key={first ? 'first' : item?.material_id} className={side > 0 ? 'page-turn-next' : side < 0 ? 'page-turn-prev' : ''}>
        <SkeletonShape when={first} label="Loading the daily history">
          <div className="flex flex-wrap items-baseline justify-between gap-x-[18px] gap-y-[4px] mb-[6px]">
            <h2 className="m-0 text-[21px] leading-[1.3] font-[700] text-text">{title}{predictive && item?.ready && <span className="ml-[12px] text-[14px] font-[600] text-accent-text">{item.method_label}, {PATTERN_TEXT[item.pattern]} demand</span>}</h2>
            <span className="text-text-secondary text-[14px]">{detail?.freshness}</span>
          </div>
          <Figures items={figures} />
          {item?.on_order_note && <div className="mt-[12px]"><Notice type="info" inline>{item.on_order_note}.{item?.warehouse_product?.note ? ` ${item.warehouse_product.note}` : ''}</Notice></div>}

          <UsageChart key={view} detail={detail} predictive={predictive} onView={onView} weekly={weekly} onMode={setWeekly} />
          {predictive && item?.pending_pattern && (
            <p className="m-[10px_0_0] p-[10px_14px] border border-line rounded-[10px] [background:var(--surface-subtle)] text-[14px] text-text-secondary" role="note">
              Pattern looks {PATTERN_TEXT[item.pending_pattern.pattern]} for {item.pending_pattern.days} of {item.pending_pattern.needed} days; method stays {item.method_label} for now.
            </p>
          )}

          <div className="mt-[14px] border border-line rounded-[10px] overflow-hidden">
          {!predictive ? (
            <Fold key="usage" title="How usage was summarized">
              <p className="m-0 text-text-secondary text-[14px] leading-[1.65]">{detail?.explanation?.descriptive}</p>
            </Fold>
          ) : (
            <Fold key="worked" title="How this was worked out" start={!item?.ready}>
              {!item?.ready ? (
                <p className="m-0 text-text-secondary text-[14px]">{item?.not_ready_reason}. No numbers are estimated until then; nothing is guessed.</p>
              ) : (
                <WorkedOutTable steps={detail?.explanation?.steps || []} />
              )}
              {item?.ready && <p className="m-[10px_0_0] text-text-secondary text-[13.5px]">Forecast error (one-step-ahead RMSE over {formatNumber(item.error_points)} days): {plainNumber(item.forecast_error, item)} {item.unit}.</p>}
            </Fold>
          )}
          <Fold title="Dips and spikes" count={(detail?.dips_and_spikes || []).length || 'None'}>
            {item?.outliers?.status === 'insufficient_history' && <p className="text-text-secondary text-[14px] m-0">Checked once there are {formatNumber(detail?.settings?.minimum_open_days ?? 14)} open days.</p>}
            {item?.outliers?.status === 'skipped_sparse' && <p className="text-text-secondary text-[14px] m-0">Not checked: more than half of the open days had no usage of this item.</p>}
            {(detail?.dips_and_spikes || []).length === 0 ? (item?.outliers?.status === 'ok' && <p className="text-text-secondary text-[14px] m-0">No day was flagged in this window.</p>) : (
              <div className={TABLE_WRAP}>
                <table className={TABLE}>
                  <thead><tr><th>Day</th><th className="er-th-right">Recorded</th><th>Note</th>{canExclude && <th><span className="sr-only">Action</span></th>}</tr></thead>
                  <tbody>
                    {detail.dips_and_spikes.map((day) => (
                      <tr key={day.date}>
                        <td>{shortDate(day.date)}</td>
                        <td className="text-right">{quantity(day.usage, item)}</td>
                        <td>
                          <b className={day.flag === 'spike' ? 'text-danger-text' : 'text-[color:var(--warning-text)]'}>{day.flag === 'spike' ? 'Spike' : 'Dip'}</b>
                          <small className="block mt-[1px] text-muted text-[12.5px]">{item?.outliers?.capped ? `Counted as ${quantity(day.adjusted_usage, item)} (capped)` : 'Counted as recorded'}</small>
                        </td>
                        {canExclude && <td><OneOffExclude locationId={resolvedLocation} item={item} day={day} onDone={afterExclude} /></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Fold>
          <Fold title="Days left out of the estimate" count={(detail?.left_out || []).reduce((sum, range) => sum + range.days, 0) || 'None'}>
            {(detail?.left_out || []).length === 0 ? <p className="text-text-secondary text-[14px] m-0">Every day in this window is counted.</p> : (
              <div className={TABLE_WRAP}>
                <table className={TABLE}>
                  <thead><tr><th>Days</th><th>Why</th><th>Detail</th></tr></thead>
                  <tbody>
                    {detail.left_out.map((range) => (
                      <tr key={`${range.status}-${range.from}`}>
                        <td className="whitespace-nowrap">{range.from === range.to ? shortDate(range.from) : `${shortDate(range.from)} – ${shortDate(range.to)}`} <small className="text-muted text-[12.5px]">({range.days} day{range.days === 1 ? '' : 's'})</small></td>
                        <td><b className="text-text">{range.label}</b></td>
                        <td>{range.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Fold>
          </div>
        </SkeletonShape>
        </div>
        </div>
      )}
    </section>
  );
}

/** What each metric brings to the top of the table. */
const LEADS = {
  stale: (i) => Boolean(i.count_stale), zero: (i) => Number(i.zero_days_percent ?? 0) > 0, left: (i) => Object.values(i.days_left_out ?? {}).some((n) => n > 0),
  low: (i) => i.status === 'low_cover', over: (i) => i.status === 'overstocked', reorder: (i) => Number(i.suggested_reorder ?? 0) > 0,
};

const SETTING_FIELDS = [
  { key: 'lookback_open_days', label: 'History window (open days)', min: 14, max: 90, step: 1 },
  { key: 'minimum_open_days', label: 'Minimum open days for an estimate', min: 7, max: 60, step: 1 },
  { key: 'low_cover_days', label: 'Low cover under (days)', min: 0, max: 60, step: 0.5 },
  { key: 'overstock_days', label: 'Overstocked over (days)', min: 1, max: 365, step: 0.5 },
  { key: 'stale_count_days', label: 'Stale count after (days)', min: 1, max: 30, step: 1 },
  { key: 'lead_time_days', label: 'Lead time (days)', min: 0, max: 365, step: 1 },
  { key: 'z_score', label: 'Safety factor (z)', min: 0, max: 3.5, step: 0.05 },
  { key: 'adi_cutoff', label: 'ADI cutoff', min: 1, max: 3, step: 0.01 },
  { key: 'cv2_cutoff', label: 'CV² cutoff', min: 0.1, max: 2, step: 0.01 },
  { key: 'ses_alpha', label: 'SES alpha', min: 0.05, max: 0.9, step: 0.05 },
  { key: 'croston_alpha', label: 'Croston alpha', min: 0.05, max: 0.9, step: 0.05 },
  { key: 'method_switch_days', label: 'Method switch after (days)', min: 1, max: 14, step: 1 },
  { key: 'trend_threshold_percent', label: 'Trend threshold (%)', min: 0, max: 100, step: 1 },
];

/** Admin edits the forecast settings; Logistics sees them read-only. */
function SettingsDialog({ editable, onClose, onSaved }) {
  const remote = useRemote(() => api.get('/estimated-requirement/settings'), []);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const settings = remote.data?.data?.settings;
  const waiting = !remote.data && !remote.error;
  const form = draft ?? settings ?? (waiting ? FORECAST_SETTINGS : null);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(SETTING_FIELDS.map((f) => [f.key, Number(form[f.key])]));
      await api.patch('/estimated-requirement/settings', { ...body, include_manual_deductions: Boolean(form.include_manual_deductions), cap_spikes_and_dips: Boolean(form.cap_spikes_and_dips) });
      onSaved();
    } catch (requestError) {
      setError(firstValidationMessage(requestError));
      setBusy(false);
    }
  };
  return (
    <Modal title="Forecast settings" onClose={onClose} size="wide" footer={editable ? (
      <>
        <button type="button" className={GHOST} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" form="forecast-settings-form" className={PRIMARY} disabled={busy || waiting || !form}>{busy ? 'Saving…' : 'Save settings'}</button>
      </>
    ) : <button type="button" className={GHOST} onClick={onClose}>Close</button>}>
      {!form ? <Notice type="error" inline>{remote.error}</Notice> : (
        <SkeletonShape when={waiting} label="Loading settings">
        <form id="forecast-settings-form" onSubmit={save} className="grid gap-3">
          {!editable && <Notice type="info" inline>Only an administrator can change these settings.</Notice>}
          <div className="grid grid-cols-[repeat(auto-fit,_minmax(220px,_1fr))] gap-3">
            {SETTING_FIELDS.map((f) => (
              <Field key={f.key} label={f.label}>
                <input type="number" min={f.min} max={f.max} step={f.step} value={form[f.key]} disabled={!editable} required onChange={(event) => setDraft({ ...form, [f.key]: event.target.value })} />
              </Field>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-text-secondary"><input type="checkbox" checked={Boolean(form.include_manual_deductions)} disabled={!editable} onChange={(event) => setDraft({ ...form, include_manual_deductions: event.target.checked })} /> Count negative physical-count corrections (spoilage, damage) as usage</label>
          <label className="flex items-center gap-2 text-[13px] text-text-secondary"><input type="checkbox" checked={Boolean(form.cap_spikes_and_dips)} disabled={!editable} onChange={(event) => setDraft({ ...form, cap_spikes_and_dips: event.target.checked })} /> Cap dips and spikes by default</label>
          {error && <Notice type="error" inline>{error}</Notice>}
        </form>
        </SkeletonShape>
      )}
    </Modal>
  );
}

/**
 * "How this was worked out", readable at a glance: each step shows its CATEGORY and its result;
 * the computation behind a result opens with the info button, so nobody has to read the maths
 * to get the answer.
 */
function splitStep(text, title) {
  const clean = String(text || '').trim();
  const rate = title === 'Daily rate' && clean.match(/^About (.+?) per day/);
  if (rate) return { result: `${rate[1]} a day`, detail: clean };
  const pick = (mark) => {
    const at = clean.lastIndexOf(mark);
    return at >= 0 ? clean.slice(at + mark.length).trim().replace(/\.$/, '') : null;
  };
  const result = pick('→') ?? pick('=');
  if (result) return { result, detail: clean };
  const stop = clean.indexOf('. ');
  if (stop > 0) return { result: clean.slice(0, stop), detail: clean.slice(stop + 2) };
  return { result: clean.replace(/\.$/, ''), detail: null };
}

function WorkedOutTable({ steps }) {
  const [open, setOpen] = useState(() => new Set());
  const toggle = (title) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });
  const ROW = 'w-full grid grid-cols-[minmax(120px,.5fr)_minmax(0,1fr)_24px] items-center gap-x-[18px] min-h-[42px] p-[8px_14px] border-0 bg-transparent text-left';
  return (
    <div className="rounded-[10px] border border-line overflow-hidden">
      {steps.map((step) => {
        const { result, detail } = splitStep(step.text, step.title);
        const isOpen = open.has(step.title);
        const line = (
          <>
            <span className="text-text-secondary text-[13.5px]">{step.title}</span>
            <span className="text-text text-[13.5px] font-medium leading-[1.45] [overflow-wrap:anywhere]">{result.charAt(0).toUpperCase() + result.slice(1)}</span>
            {detail ? <FaChevronDown aria-hidden="true" className={`justify-self-end text-[13px] transition-transform duration-300 ${isOpen ? 'rotate-180 text-accent-text' : 'text-muted'}`} /> : <span />}
          </>
        );
        return (
          <div key={step.title} className="border-t border-line first:border-t-0">
            {detail ? <button type="button" aria-expanded={isOpen} title={isOpen ? 'Hide the computation' : 'Show how this was computed'} onClick={() => toggle(step.title)} className={`ui-focus ${ROW} cursor-pointer transition-colors hover:bg-hover ${isOpen ? 'bg-hover' : ''}`}>{line}</button> : <div className={ROW}>{line}</div>}
            {detail && (
              <div className={`fc-step ${isOpen ? 'is-open' : ''}`}>
                <div aria-hidden={!isOpen}>
                  <p className="m-[2px_18px_16px] p-[12px_16px] rounded-[9px] [background:color-mix(in_srgb,var(--accent)_9%,transparent)] text-text text-[14.5px] leading-[1.7] tabular-nums">{detail}</p>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function EstimatedRequirement({ embedded = false }) {
  const { role } = useAuth();
  const isFranchisee = role === 'franchisee';
  const isAdmin = role === 'admin';
  const canExclude = role === 'admin' || role === 'logistics';
  const navigate = useNavigate();

  const [view, setView] = useState('descriptive');
  const [locationId, setLocationId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [horizon, setHorizon] = useState(7);
  const [dips, setDips] = useState('cap');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
  // The metric that was clicked: its items come first in the table, the others stay below them.
  const [lead, setLead] = useState('');
  const [leftOutOpen, setLeftOutOpen] = useState(false);
  // The side the next item comes in from: 1 the right, -1 the left, 0 no movement.
  const [side, setSide] = useState(0);
  // The selected item (its detail panel sits under the table).
  const [selectedId, setSelectedId] = useState(null);
  const [liveTick, setLiveTick] = useState(0);
  const panelRef = useRef(null);
  const [follow, setFollow] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [openingDraft, setOpeningDraft] = useState('');
  const [openingBusy, setOpeningBusy] = useState(false);
  const [openingError, setOpeningError] = useState('');

  const remote = useRemote(
    () => api.get('/estimated-requirement', {
      location_id: locationId || undefined,
      brand_id: brandId || undefined,
      horizon,
      dips,
    }),
    [locationId, brandId, horizon, dips],
  );

  const loaded = remote.data?.data;
  const branches = useMemo(() => loaded?.locations || [], [loaded]);
  // Waiting also until the first branch of the list is chosen (a second request).
  const waiting = remote.loading || (!remote.error && !isFranchisee && !locationId && branches.length > 0);
  const payload = waiting ? ESTIMATE : loaded;
  const location = payload?.location;


  useEffect(() => {
    if (isFranchisee || locationId || branches.length === 0) return;
    setLocationId(String(branches[0].id));
  }, [branches, isFranchisee, locationId]);

  const items = useMemo(() => payload?.items || [], [payload]);
  const predictive = view === 'predictive';

  const sortedItems = useMemo(() => {
    const value = (item) => {
      switch (sort.key) {
        case 'name': return item.name?.toLowerCase() || '';
        case 'onhand': return item.on_hand ?? -1;
        case 'avg': return item.avg_daily_use ?? -1;
        case 'last7': return item.last_7_days ?? -1;
        case 'zero': return item.zero_days_percent ?? -1;
        case 'trend': return item.trend?.change_percent ?? Number.NEGATIVE_INFINITY;
        case 'counted': return item.days_since_count ?? Number.MAX_SAFE_INTEGER;
        case 'status': return STATUS_ORDER[item.status] ?? 9;
        case 'cover': return item.days_of_cover ?? Number.MAX_SAFE_INTEGER;
        case 'method': return item.method_label || 'zz';
        case 'need': return item.estimated_need ?? -1;
        case 'reorder': return item.suggested_reorder ?? -1;
        default: return 0;
      }
    };
    const direction = sort.dir === 'asc' ? 1 : -1;
    const needle = search.trim().toLowerCase();
    const matches = needle
      ? items.filter((item) => `${item.name} ${item.variant ?? ''} ${item.brand_name ?? ''}`.toLowerCase().includes(needle))
      : items;
    const leads = LEADS[lead];
    return [...matches].sort((a, b) => {
      if (leads && leads(a) !== leads(b)) return leads(a) ? -1 : 1;
      const left = value(a);
      const right = value(b);
      if (left === right) return String(a.name).localeCompare(String(b.name));
      return left > right ? direction : -direction;
    });
  }, [items, sort, search, lead]);

  const paged = usePaged(sortedItems, [view, sort.key, sort.dir, lead, search, locationId, horizon, dips].join('|'), TABLE_PAGE_SIZE);

  const switchView = (next) => {
    setView(next);
    setLead('');
    // Descriptive: by name; Predictive: worst status first (Low cover, Normal, Overstocked, No estimate).
    setSort(next === 'predictive' ? { key: 'status', dir: 'asc' } : { key: 'name', dir: 'asc' });
  };
  // From the chart: the other view of the same item, which stays open (also when it is on another page of the table).
  const viewItem = useCallback((next) => { switchView(next); setFollow((n) => n + 1); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSort = (key) => {
    setLead('');
    setSort((current) => (current.key === key
      ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: ['name', 'status', 'cover', 'counted', 'method'].includes(key) ? 'asc' : 'desc' }));
  };

  const saveOpeningDate = async (event) => {
    event.preventDefault();
    setOpeningBusy(true);
    setOpeningError('');
    try {
      await api.patch('/estimated-requirement/opening-date', { location_id: location?.id, opening_date: openingDraft || null });
      setOpeningDraft('');
      await remote.reload({ silent: true });
    } catch (requestError) {
      setOpeningError(firstValidationMessage(requestError));
    } finally {
      setOpeningBusy(false);
    }
  };

  // New usage, voids, closures, exclusions, settings or classes elsewhere: re-read in place.
  useForecastLiveRefresh(() => {
    void remote.reload({ silent: true });
    setLiveTick((n) => n + 1);
  });

  const summary = payload?.summary;
  // The selection survives view, horizon and dips changes; it is cleared when the item is no longer listed
  // (another branch, a search that hides it).
  const selected = selectedId !== null && (loaded?.items ?? []).some((i) => i.material_id === selectedId) ? selectedId : null;
  const open = (id) => {
    const at = (x) => sortedItems.findIndex((entry) => entry.material_id === x);
    setSide(selected === null || id === null ? 0 : Math.sign(at(id) - at(selected)));
    setSelectedId(id);
  };
  useEffect(() => {
    if (!follow) return;
    const index = sortedItems.findIndex((entry) => entry.material_id === selected);
    if (index < 0) return;
    paged.setPage(Math.floor(index / TABLE_PAGE_SIZE) + 1);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    panelRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, [follow]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleRow = (item) => open(selected === item.material_id ? null : item.material_id);
  useEffect(() => {
    if (selected === null || !panelRef.current) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    panelRef.current.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, [selected]);
  const rowProps = (item) => ({
    onClick: () => toggleRow(item),
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleRow(item); }
    },
    tabIndex: 0,
    'aria-selected': selected === item.material_id,
    'aria-expanded': selected === item.material_id,
    className: `cursor-pointer [&:hover_td]:[background:var(--hover)] [&:focus-visible_td]:[background:var(--hover)] [&:focus-visible_td]:[outline:none] [&:focus-visible_td:first-child]:[box-shadow:inset_3px_0_0_var(--accent)] ${selected === item.material_id ? '[&_td]:[background:color-mix(in_srgb,_var(--accent)_10%,_transparent)]! [&_td:first-child]:[box-shadow:inset_3px_0_0_var(--accent)]' : ''}`,
  });
  const nameCell = (item) => (
    <td>
      <strong>{item.name}</strong>
      <small className="block mt-[1px] text-muted text-[12.5px]">{[item.variant, item.brand_name].filter(Boolean).join(' · ')}</small>
    </td>
  );
  const left = summary?.days_excluded ?? {};
  const mix = summary?.method_mix ?? {};
  const split = [left.closed ? `${left.closed} closed` : '', left.excluded ? `${left.excluded} excluded` : '', left.no_records ? `${left.no_records} no records` : '', left.no_production ? `${left.no_production} no production` : ''].filter(Boolean).join(' · ');
  const metrics = !summary ? [] : predictive ? [
    { key: '', icon: FaBoxesStacked, label: 'Items tracked', count: formatNumber(summary.items_tracked), caption: 'raw materials', still: true },
    { key: 'low', icon: FaTriangleExclamation, label: 'Low cover', count: formatNumber(summary.low_cover), caption: `under ${formatNumber(summary.low_cover_days)} days`, tone: 'danger' },
    { key: 'over', icon: FaBoxesStacked, label: 'Overstocked', count: formatNumber(summary.overstocked), caption: `over ${formatNumber(summary.overstock_days)} days`, tone: 'warning' },
    { key: 'reorder', icon: FaArrowTrendUp, label: 'Reorders suggested', count: formatNumber(summary.reorders_suggested), caption: `covers ${formatNumber(summary.cover_days)} days`, tone: 'success' },
    { key: 'method', icon: FaChartLine, label: 'Method mix', count: `${mix.wma ?? 0} / ${mix.ses ?? 0} / ${mix.croston ?? 0}`, caption: 'WMA / SES / Croston', hint: 'Click to group the items by method', on: sort.key === 'method', onClick: () => toggleSort('method') },
  ] : [
    { key: '', icon: FaBoxesStacked, label: 'Items tracked', count: formatNumber(summary.items_tracked), caption: 'raw materials', still: true },
    { key: 'stale', icon: FaClockRotateLeft, label: 'Stale counts', count: formatNumber(summary.stale_counts), caption: `counted ${formatNumber(summary.stale_count_days)}+ days ago, or never` },
    { key: 'zero', icon: FaCalendarDays, label: 'Avg zero-usage days', count: summary.avg_zero_days_percent === null ? '—' : `${formatNumber(summary.avg_zero_days_percent, 0)}%`, caption: 'across items' },
    { key: 'left', icon: FaCalendarXmark, label: 'Days left out', count: formatNumber(left.total ?? 0), caption: split || 'none in the window' },
  ];
  const TOOL = 'min-h-[36px]! px-[13px]! rounded-[9px]! text-[13px]! font-semibold!';

  const body = (
    <>
      <div className="flex flex-col gap-[6px]">
      {!embedded && <PageTitle>Analytics and Forecasting</PageTitle>}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-[8px] border-b border-line">
        <div role="tablist" aria-label="View" className="flex gap-1">
          {[['descriptive', 'Descriptive'], ['predictive', 'Predictive']].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => { if (view !== key) switchView(key); }}
              className={`ui-focus px-[14px] py-[10px] -mb-px border-0 border-b-2 bg-transparent text-[14px] font-semibold cursor-pointer transition-colors ${view === key ? 'border-[#6366f1] text-text' : 'border-transparent text-muted hover:text-text'}`}>{label}</button>
          ))}
        </div>
        {canExclude && !embedded && (
          <div className="flex flex-wrap items-center gap-[8px] pb-[8px]">
            <Button className={TOOL} onClick={() => navigate('/estimated-requirement/network')}><FaMapLocationDot aria-hidden="true" />All branches</Button>
            <Button className={TOOL} disabled={!loaded?.location} onClick={() => setLeftOutOpen(true)}><FaCalendarXmark aria-hidden="true" />Days left out</Button>
            <Button className={TOOL} onClick={() => setSettingsOpen(true)}><FaGear aria-hidden="true" />Settings</Button>
          </div>
        )}
      </div>
      </div>

      {remote.error && <Notice type="error">{remote.error}</Notice>}

      <SkeletonShape when={waiting} label="Loading the estimate" className="flex flex-col gap-[16px]">
      {summary && <MetricStrip label="Estimate summary" value={lead} onPick={setLead} items={metrics} />}

      <div data-sk-skip="" className="er-filters flex flex-wrap items-center gap-[8px]">
        {!isFranchisee && (
          <>
            <div className="flex-[1_1_230px] max-w-[360px]">
              <BranchCombobox
                required
                className="w-full h-[40px] px-[12px] border border-input-line rounded-[10px] bg-input-bg text-text text-[14px] font-medium"
                branches={branches}
                value={locationId}
                extra={canExclude ? [{ value: ALL_BRANCHES, label: 'All branches — network view' }] : []}
                onChange={(next) => {
                  if (next === ALL_BRANCHES) { navigate('/estimated-requirement/network'); return; }
                  setSelectedId(null);
                  setLocationId(next);
                }}
              />
            </div>
            <label className={FILTER}>
              <select aria-label="Brand" value={brandId} onChange={(event) => setBrandId(event.target.value)} className={SELECT}>
                <option value="">All brands</option>
                {(loaded?.brands || []).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
              <ClearButton show={brandId} onClear={() => setBrandId('')} what="brand" />
            </label>
          </>
        )}
        <label className={FILTER}>Horizon
          <select value={horizon} onChange={(event) => setHorizon(Number(event.target.value))} className={SELECT}>
            {HORIZONS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
          </select>
        </label>
        <label className={FILTER}>Dips and spikes
          <select value={dips} onChange={(event) => setDips(event.target.value)} className={SELECT}>
            <option value="cap">Capped</option>
            <option value="raw">Included</option>
          </select>
        </label>
        <label className={`${FILTER} ml-auto flex-[1_1_190px]! max-w-[320px]`}>Search
          <input aria-label="Find an item" placeholder="Raw material" value={search} onChange={(event) => setSearch(event.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
          <ClearButton show={search} onClear={() => setSearch('')} what="search" />
        </label>
      </div>

      {location?.opening_date_needed && (
        <div className="flex gap-3 items-start p-[14px_16px] mb-4 border border-[color:color-mix(in_srgb,_var(--warning)_35%,_transparent)] [background:color-mix(in_srgb,_var(--warning)_10%,_transparent)] rounded-[14px] later:[&>svg]:text-[color:var(--warning-text)] [&>svg]:mt-[2px] [&>svg]:flex-none [&_strong]:block later-4:[&_strong]:text-text later:[&_strong]:text-[13.5px] [&_p]:m-[4px_0_0] [&_p]:text-text-secondary [&_p]:text-[12.5px] [&_p]:max-w-[70ch]">
          <FaTriangleExclamation aria-hidden="true" />
          <div>
            <strong>Opening date needed</strong>
            <p>
              This branch has not recorded any activity yet, so its past days are not counted as zero usage.
              {isAdmin ? ' Set the date it started operating, or wait for its first production record.' : ' An administrator can set the opening date.'}
            </p>
            {isAdmin && (
              <form className="flex gap-2 mt-[10px] flex-wrap" onSubmit={saveOpeningDate}>
                <input type="date" value={openingDraft} required onChange={(event) => setOpeningDraft(event.target.value)} />
                <button type="submit" className={PRIMARY} disabled={openingBusy}>Save opening date</button>
              </form>
            )}
            {openingError && <small className="block mt-[6px] text-danger-text">{openingError}</small>}
          </div>
        </div>
      )}

      {!location ? (
        <EmptyState art="products" label="Choose a *branch*" detail="Pick one above to see its estimated requirement." />
      ) : (
        <>
          <section className="[background:var(--panel)] border border-line rounded-[8px] overflow-hidden">
            <header className="flex flex-wrap items-baseline justify-between gap-x-[18px] gap-y-[2px] p-[12px_16px] border-b border-line">
              <h2 className="m-0 text-[16px] font-[700] text-text">{location.name}</h2>
              <p className="m-0 text-[13.5px] text-text-secondary">{summary?.freshness} · last {formatNumber(payload?.settings?.lookback_open_days ?? 28)} open days{location.effective_opening_date ? `, open since ${shortDate(location.effective_opening_date)}, ${location.effective_opening_date.slice(0, 4)}` : ''}</p>
            </header>

            {sortedItems.length === 0 ? (
              (search.trim()
                ? <EmptyState art="search" label="No *items* found" detail={`Nothing in this branch matches “${search.trim()}”.`} />
                : <EmptyState art="products" label="No *raw materials* tracked yet" detail="Add materials and record production for this branch." />)
            ) : (
              <PageTurn paged={paged}>
              <div key={view} style={{ '--from': predictive ? '28px' : '-28px' }} className={`${TABLE_WRAP} [animation:tab-in_.3s_cubic-bezier(.2,.8,.2,1)_backwards] motion-reduce:animate-none!`}>
                <table className={TABLE}>
                  <thead>
                    {predictive ? (
                      <tr>
                        <SortHeader label="Raw material" sortKey="name" sort={sort} onSort={toggleSort} />
                        <SortHeader label="On hand / on order" sortKey="onhand" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Days of cover" sub="incl. on order" sortKey="cover" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Status" sortKey="status" sort={sort} onSort={toggleSort} />
                        <SortHeader label="Method" sortKey="method" sort={sort} onSort={toggleSort} />
                        <SortHeader label={`Est. need (${horizon} d)`} sortKey="need" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Suggested reorder" sub={`covers ${formatNumber(summary?.cover_days ?? horizon)} days`} sortKey="reorder" sort={sort} onSort={toggleSort} align="right" />
                      </tr>
                    ) : (
                      <tr>
                        <SortHeader label="Raw material" sortKey="name" sort={sort} onSort={toggleSort} />
                        <SortHeader label="On hand" sortKey="onhand" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Avg daily use" sortKey="avg" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Last 7 days" sortKey="last7" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Zero days" sortKey="zero" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Trend" sortKey="trend" sort={sort} onSort={toggleSort} align="right" />
                        <SortHeader label="Last counted" sortKey="counted" sort={sort} onSort={toggleSort} align="right" />
                      </tr>
                    )}
                  </thead>
                  <tbody>
                    {paged.slice.map((item) => (predictive ? (
                      <tr key={item.material_id} {...rowProps(item)}>
                        {nameCell(item)}
                        <td className="text-right whitespace-nowrap">
                          {plainNumber(item.on_hand, item)} / {item.on_order === null ? '—' : plainNumber(item.on_order, item)} {item.unit}
                          {item.on_order_note && <small className="block mt-[2px] text-[color:var(--warning-text)] text-[12.5px]">{item.on_order_note}</small>}
                        </td>
                        <td className="text-right">{item.days_of_cover === null ? '—' : `${formatNumber(item.days_of_cover, 1)} d`}</td>
                        <td><span className={`font-[600] ${TONE[item.status] ?? 'text-muted'}`}>{STATUS_LABEL[item.status] || item.status}</span></td>
                        <td><MethodCell item={item} /></td>
                        <td className="text-right">{item.ready ? quantity(item.estimated_need, item) : '—'}</td>
                        <td className="text-right">
                          {!item.ready ? '—' : item.suggested_reorder ? <strong className="text-accent-text [.er-table_td_&]:font-[700]">{quantity(item.suggested_reorder, item)}</strong> : quantity(0, item)}
                          {item.ready && item.cover_capped && <small className="block text-muted text-[12.5px]">Capped at {formatNumber(item.cover_days)} days</small>}
                        </td>
                      </tr>
                    ) : (
                      <tr key={item.material_id} {...rowProps(item)}>
                        {nameCell(item)}
                        <td className="text-right">{quantity(item.on_hand, item)}</td>
                        <td className="text-right">{item.open_days ? plainNumber(item.avg_daily_use, item) : <span className="text-muted text-[13px]">{item.not_ready_reason}</span>}</td>
                        <td className="text-right">{plainNumber(item.last_7_days, item)}</td>
                        <td className="text-right">{item.zero_days_percent === null ? '—' : `${formatNumber(item.zero_days_percent, 0)}%`}</td>
                        <td className="text-right"><TrendText trend={item.trend} /></td>
                        <td className={`text-right whitespace-nowrap ${item.count_stale ? 'text-[color:var(--warning-text)]!' : ''}`}>{item.days_since_count === null ? 'Never' : `${item.days_since_count} d ago`}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
              </PageTurn>
            )}
            <Pager paged={paged} label="items" spread />
          </section>

          {selected !== null && (
            <ItemDetailPanel
              locationId={locationId || location?.id}
              materialId={selected}
              horizon={horizon}
              dips={dips}
              view={view}
              canExclude={canExclude}
              liveTick={liveTick}
              panelRef={panelRef}
              side={side}
              onClose={() => open(null)}
              onView={viewItem}
              onChanged={() => { void remote.reload({ silent: true }); }}
              nav={(() => {
                const index = sortedItems.findIndex((entry) => entry.material_id === selected);
                if (index < 0) return null;
                const go = (to) => {
                  open(sortedItems[to].material_id);
                  paged.setPage(Math.floor(to / TABLE_PAGE_SIZE) + 1);
                };
                const label = (entry) => (entry ? `${entry.name}${entry.variant ? ` · ${entry.variant}` : ''}` : null);
                return {
                  index,
                  total: sortedItems.length,
                  currentName: label(sortedItems[index]),
                  prevName: label(sortedItems[index - 1]),
                  nextName: label(sortedItems[index + 1]),
                  onPrev: index > 0 ? () => go(index - 1) : null,
                  onNext: index < sortedItems.length - 1 ? () => go(index + 1) : null,
                };
              })()}
            />
          )}

        </>
      )}
      </SkeletonShape>

      <p className="m-0 text-muted text-[13px]">{payload?.note || NOTE}</p>

      {leftOutOpen && loaded?.location && <LeftOutDays location={loaded.location} onClose={() => setLeftOutOpen(false)} onChanged={() => { void remote.reload({ silent: true }); setLiveTick((n) => n + 1); }} />}

      {settingsOpen && (
        <SettingsDialog
          editable={isAdmin}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => { setSettingsOpen(false); void remote.reload({ silent: true }); }}
        />
      )}
    </>
  );

  return embedded ? <div className="flex flex-col gap-[16px]">{body}</div>
    : <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px] flex flex-col gap-[16px]">{body}</div>;
}
