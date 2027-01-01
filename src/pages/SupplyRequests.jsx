// Supply Requests: the one place where Admin and Logistics see and work every request.
// KPI cards and tabs come with counts from the API (GET /supply-requests meta), the toolbar filters
// and sorts on the server, a row opens the drawer, and each action opens its own modal.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { FaGear, FaXmark } from 'react-icons/fa6';
import {
  MdOutlineAccessTime, MdOutlineAssignment, MdOutlineCalendarMonth, MdOutlineCheckCircleOutline, MdOutlineFactCheck, MdOutlineFindInPage, MdOutlineGridView,
  MdOutlineInventory2, MdOutlineLocalShipping, MdOutlineLock, MdOutlineManageSearch, MdOutlinePauseCircleOutline, MdOutlinePlayCircleOutline, MdOutlineWarningAmber,
} from 'react-icons/md';
import { api, firstValidationMessage } from '../lib/api';
import useRecordNews, { newsPages } from '../lib/useRecordNews';
import { NewsDot, PageTitle } from '../components/redesign/ui';
import useRemote from '../lib/useRemote';
import { setHeaderCrumb } from '../lib/headerCrumbs';
import { formatDate, formatNumber } from '../lib/format';
import { EmptyState, Notice, Pagination } from '../components/ApiUi';
import SkeletonView from '../components/SkeletonView';
import BranchCombobox from '../components/BranchCombobox';
import DatePickerField from '../components/DatePickerField';
import { rowActionLabel } from '../lib/supplyActions';
import { STATUSES, supplyStatusLabel } from '../lib/supplyStatus';
import SupplyDrawer from '../components/supply/SupplyDrawer';
import MarkDispatchedModal from '../components/supply/MarkDispatchedModal';
import MarkDeliveredModal from '../components/supply/MarkDeliveredModal';
import DateRevisionModal from '../components/supply/DateRevisionModal';
import SupplySettingsModal from '../components/supply/SupplySettingsModal';
import {
  ConfirmActionModal, FindingsModal, FulfillmentModal, ReasonModal, RequestDateModal, ResolveDiscrepancyModal, RestockDateModal, ShortageModal,
} from '../components/supply/SupplyModals';
import { Chip, Stepper, UrgencyText } from '../components/supply/supplyUi';
import { BTN_GHOST, BTN_PRIMARY, BTN_STEP, TOOL, PANEL, branchLabel, waitingText } from '../components/supply/supplyStyles';
import { useAuth } from '../context/AuthContext';
import Clearable from '../components/Clearable';

/** Icon shown before a row action label; labels without a match stay text-only. */
const ACTION_ICONS = {
  'Review': MdOutlineFindInPage, 'Review date': MdOutlineFindInPage, 'Review shortage': MdOutlineFindInPage,
  'Resolve': MdOutlineFactCheck, 'Resume': MdOutlinePlayCircleOutline, 'Start preparing': MdOutlinePlayCircleOutline,
  'Dispatch': MdOutlineLocalShipping, 'Encode POD': MdOutlineInventory2, 'Confirm schedule': MdOutlineCalendarMonth,
  'Complete': MdOutlineCheckCircleOutline,
};
const actionIcon = (label) => {
  const Icon = ACTION_ICONS[label];
  return Icon ? <Icon aria-hidden="true" className="text-[16px] shrink-0" /> : null;
};
const TAB_ICONS = {
  needs_action: MdOutlineAssignment, all: MdOutlineGridView, under_review: MdOutlineManageSearch, on_hold: MdOutlinePauseCircleOutline,
  scheduled_preparing: MdOutlineCalendarMonth, dispatched: MdOutlineLocalShipping, discrepancy: MdOutlineWarningAmber,
  completed: MdOutlineCheckCircleOutline, closed: MdOutlineLock,
};
/** Count tone: alerts are red, work in progress is blue, completed is green; zero stays neutral. */
const COUNT_TONE = {
  needs_action: 'danger', discrepancy: 'danger', overdue: 'danger',
  under_review: 'accent', on_hold: 'accent', scheduled_preparing: 'accent', dispatched: 'accent',
  completed: 'success',
};
const countClass = (key, value) => `cat-count ${value > 0 && COUNT_TONE[key] ? `is-${COUNT_TONE[key]}` : ''}`;
const TABS = [
  ['needs_action', 'Needs my action'], ['all', 'All'], ['under_review', 'Under review'], ['on_hold', 'On hold'],
  ['scheduled_preparing', 'Scheduled / Preparing'], ['dispatched', 'Dispatched'], ['discrepancy', 'Discrepancy'],
  ['completed', 'Completed'], ['closed', 'Closed'],
];
/** An empty list here is good news: a check instead of a drawing. */
const DONE_TABS = ['needs_action', 'discrepancy', 'overdue'];
/** Rows per page in the list. */
const PAGE_SIZE = 7;
/** One full lap of the action button's loading ring — kept in step with the CSS animation. */
const ORBIT_MS = 900;
/** Drawer actions that post straight away — they confirm once before running. */
const DIRECT_ACTIONS = {
  start_review: ['start-review', 'Review started.'],
  endorse: ['endorse', 'Endorsed – Full: stock reserved and sent to Logistics.'],
  resume: ['resume', 'Resumed: stock reserved and sent to Logistics.'],
  accept_schedule: ['accept-schedule', 'Schedule accepted. The branch was notified.'],
  start_preparing: ['prepare', 'Preparing started.'],
};
/** Finished statuses: shown only under the Completed tab. */
const DONE_STATUSES = ['completed', 'completed_with_discrepancy'];
/** Overdue is a filter on open requests, so it lives here as its own category. */
const OVERDUE_TAB = { key: 'overdue', label: 'Overdue', target: { tab: 'all', overdue: '1' } };
const SORTS = [['activity', 'Recent activity'], ['priority', 'Priority'], ['newest', 'Date requested: newest'], ['oldest', 'Date requested: oldest'], ['target', 'Target delivery date'], ['branch', 'Branch A–Z'], ['brand', 'Brand']];
const EMPTY_FILTERS = { search: '', brand_id: '', urgency: '', from: '', to: '', sort: 'activity' };
/** What an empty tab means, in words. */
const EMPTY = {
  needs_action: ['Nothing is *waiting for you*', 'New requests and steps for your role appear here.'],
  all: ['No *supply requests* yet', 'Branches create requests in their portal.'],
  under_review: ['Nothing to *review*', 'Submitted and returned requests appear here.'],
  on_hold: ['Nothing is *on hold*', 'Requests held for a restock appear here.'],
  scheduled_preparing: ['Nothing to *schedule or prepare*', 'Endorsed requests appear here.'],
  dispatched: ['Nothing is *on the road*', 'Dispatched and delivered requests appear here until the branch confirms.'],
  discrepancy: ['No *discrepancies*', 'Receipts with damaged or short items appear here.'],
  completed: ['Nothing *completed* yet', 'Finished requests appear here.'],
  closed: ['Nothing *rejected or cancelled*', 'Closed requests appear here.'],
  overdue: ['Nothing is *overdue*', 'Every request is within its working-day deadline.'],
};

function itemsSummary(request) {
  const names = (request.items || []).map((i) => i.product?.name || i.product_name_snapshot || 'Item');
  return { count: names.length, first: names.slice(0, 2).join(', ') + (names.length > 2 ? '…' : '') };
}

/** When the branch sent the request — the timestamp the drawer calls "Requested on". */
/** The newest thing that happened to a request: a status/step change or any other update. */
function latestActivity(request) {
  const times = [request.status_changed_at, request.updated_at, request.created_at]
    .map((v) => (v ? new Date(v).getTime() : 0))
    .filter((t) => Number.isFinite(t));
  return times.length ? Math.max(...times) : 0;
}

function RequestedCell({ request }) {
  const date = request.submitted_at || request.created_at;
  return <span className="block text-text text-[13px] whitespace-nowrap">{date ? formatDate(date) : '—'}</span>;
}

function TargetCell({ request }) {
  const date = request.effective_delivery_date || request.target_delivery_date;
  return (
    <>
      <span className="block text-text text-[13px]">{date ? formatDate(date) : '—'}</span>
      {request.overdue && <span className="block mt-[3px] text-danger-text text-[12px]" title={request.overdue_reason}>Overdue</span>}
    </>
  );
}

/**
 * The stage, its name, and under it one line with what happened or whose turn it is, always in the same place.
 * `mine`: the list of what waits for this user, where the turn goes without saying.
 */
function ProgressCell({ request, mine = false }) {
  const note = request.pending_shortage ? ['Shortage reported', 'text-danger-text'] : request.pending_date_change ? ['New date requested', 'text-[color:var(--warning-text)]'] : null;
  const turn = mine ? '' : waitingText(request.owners);
  return (
    <>
      <Stepper status={request.status} />
      <div className="mt-[6px] text-text text-[13px] leading-[18px]">{supplyStatusLabel(request.status)}</div>
      <div className="min-h-[17px] text-muted text-[12px] leading-[17px]">
        {note && <span className={note[1]}>{note[0]}</span>}{note && turn && ' · '}{turn}
      </div>
    </>
  );
}

/** The rows that give the first loading view its shape. */
const SAMPLE_ROWS = Array.from({ length: PAGE_SIZE }, (_, i) => ({
  id: `sample-${i}`, status: ['under_review', 'preparing', 'dispatched'][i % 3], urgency: 'normal', owners: ['admin'], request_number: 'SR-2026-00000',
  location: { name: i % 2 ? 'Brand Branch City Name' : 'Brand Branch City Name, Barangay' }, items: [{}, {}], created_at: '2026-01-01', target_delivery_date: '2026-01-10',
}));

export default function SupplyRequests() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'needs_action';
  const overdue = params.get('overdue') === '1';
  const locationId = params.get('location_id') || '';
  // A dashboard chevron links here with one exact stage, which narrows the list below its tab.
  const stageParam = params.get('stage') || '';
  const stage = STATUSES.includes(stageParam) ? stageParam : '';
  const page = Number(params.get('page') || 1);
  const [filters, setFilters] = useState(() => ({ ...EMPTY_FILTERS, ...Object.fromEntries([...params.entries()].filter(([k]) => k in EMPTY_FILTERS)) }));
  const [search, setSearch] = useState(filters.search);
  const [drawerId, setDrawerId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [modal, setModal] = useState(null); // { key, request }
  const [notice, setNotice] = useState({ type: '', text: '' });
  const [brands, setBrands] = useState([]);
  const [branchOptions, setBranchOptions] = useState([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showAllTabs, setShowAllTabs] = useState(false);
  const [pageDir, setPageDir] = useState(1);
  // Key of the drawer action currently in flight — its button shows the loading ring.
  const [busyAction, setBusyAction] = useState('');
  // The one-click action waiting for its second confirmation.
  const [confirming, setConfirming] = useState(null);

  const update = useCallback((patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {    if (v === '' || v === null || v === undefined) next.delete(k); else next.set(k, v); }
    if (!('page' in patch)) next.delete('page');
    // Switching tabs drops a chevron's stage narrowing; paging and filters keep it.
    if ('tab' in patch && !('stage' in patch)) next.delete('stage');
    setParams(next, { replace: true });
  }, [params, setParams]);

  // The header trail names the category you are looking at: Operations / Supply requests /
  // Needs my action. "All" is the default view, so it adds no crumb; the Supply requests
  // crumb then links back to All.
  const activeCategory = overdue
    ? 'Overdue'
    : stage
      ? supplyStatusLabel(stage)
      : (TABS.find(([key]) => key === tab)?.[1] || '');
  useEffect(() => {
    if (!overdue && !stage && tab === 'all') return undefined;
    setHeaderCrumb({ label: activeCategory, back: () => update({ tab: 'all', overdue: '' }) });
    return () => setHeaderCrumb(null);
    // `update` is rebuilt from the URL each render; only the category should re-register.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCategory, overdue, stage, tab]);

  // Search waits for typing to pause.
  useEffect(() => {
    const t = window.setTimeout(() => { if (search !== filters.search) { setFilters((f) => ({ ...f, search })); update({ search }); } }, 300);
    return () => window.clearTimeout(t);
  }, [search, filters.search, update]);
  useEffect(() => { api.get('/brands').then((r) => setBrands(r.data || [])).catch(() => {}); }, []);
  // Only branches that have an active (open) supply request are offered in the branch search.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const byId = new Map();
      let page = 1;
      let lastPage = 1;
      do {
        const r = await api.get('/supply-requests', { view: 'active', per_page: 100, page });
        for (const row of r.data || []) if (row.location && !byId.has(row.location.id)) byId.set(row.location.id, row.location);
        lastPage = r.meta?.last_page || 1;
        page += 1;
      } while (page <= lastPage && !cancelled);
      if (!cancelled) setBranchOptions([...byId.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))));
    })().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // A stage view needs the whole open list ("all") so it can narrow and page it here; so does
  // "Recent activity", which is ordered on this side so it works before the API is deployed.
  const wideList = tab === 'all' || Boolean(stage) || filters.sort === 'activity';
  const query = useMemo(() => ({
    tab: stage ? 'all' : tab, page: wideList ? 1 : page, per_page: wideList ? 100 : PAGE_SIZE,
    overdue: overdue ? 1 : '', location_id: locationId, ...filters,
    // Ordered locally, so the API never has to know this sort and the list still loads today.
    ...(filters.sort === 'activity' ? { sort: '' } : {}),
  }), [tab, stage, wideList, page, overdue, locationId, filters]);
  const queryKey = JSON.stringify(query);
  const remote = useRemote(async () => ({ ...(await api.get('/supply-requests', query)), key: queryKey }), [queryKey, reloadKey]);
  // Another tab, filter or page is on its way: the table shows its loading view. A refresh of the same list does not.
  const waiting = !remote.error && remote.data?.key !== queryKey;
  // All leaves out finished requests (they stay under Completed). Filtered and paged here so it works before the API is deployed.
  const fetchedRows = remote.data?.data || [];
  const openRows = tab === 'all' || stage ? fetchedRows.filter((r) => !DONE_STATUSES.includes(r.status)) : fetchedRows;
  const stagedRows = stage ? openRows.filter((r) => r.status === stage) : openRows;
  // Most recent activity first — a request that just moved a step jumps to the top of the table.
  const listRows = filters.sort === 'activity'
    ? [...stagedRows].sort((a, b) => latestActivity(b) - latestActivity(a) || Number(b.id) - Number(a.id))
    : stagedRows;
  const allLast = Math.max(1, Math.ceil(listRows.length / PAGE_SIZE));
  const allPage = Math.min(page, allLast);
  const allMeta = { current_page: allPage, per_page: PAGE_SIZE, total: listRows.length, last_page: allLast };
  const readyRows = wideList ? listRows.slice((allPage - 1) * PAGE_SIZE, allPage * PAGE_SIZE) : fetchedRows;
  const rows = waiting ? SAMPLE_ROWS : readyRows;
  const TableShape = waiting ? SkeletonView : React.Fragment;
  const meta = wideList ? allMeta : remote.data?.meta;
  const tabs = remote.data?.meta?.tabs || {};
  const kpis = remote.data?.meta?.kpis || {};

  const { reload } = remote;
  // The blue dot: a step done by somebody else, until this user opens the request.
  const { newsOf, see } = useRecordNews('supply_request', remote.data, reload);
  const newsMeta = remote.data?.meta ?? {};
  const marks = wideList ? newsPages(listRows, newsOf, PAGE_SIZE) : newsMeta.news_pages ?? [];
  // All shows every open request and Completed the finished ones, so only these two tabs carry a dot.
  const tabHasNews = (key) => key !== tab && ['all', 'completed'].includes(key) && (newsMeta.news_tabs ?? []).includes(key);
  useEffect(() => {
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible' && !modal) void reload({ silent: true }); }, 10000);
    return () => window.clearInterval(interval);
  }, [reload, modal]);

  // A notification opens its request (the bell passes it in the navigation state).
  const focusId = Number(location.state?.focusSupplyRequestId) || null;
  // The next notification opens its own request, also over one that is already open.
  useEffect(() => { if (focusId) setDrawerId(focusId); }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const openId = drawerId ?? focusId;
  useEffect(() => { if (openId) see(fetchedRows.find((r) => Number(r.id) === Number(openId)) ?? null); }, [openId, Boolean(remote.data)]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeDrawer = () => {
    setDrawerId(null);
    if (focusId) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  };

  /** The branch's full view. The request is kept in the history, so Back opens it again. */
  const openBranch = (request) => {
    navigate(`${location.pathname}${location.search}`, { replace: true, state: { focusSupplyRequestId: request.id } });
    navigate('/branches', { state: { focusBranch: { id: Number(request.location?.id ?? request.location_id), full: true } } });
  };

  const refresh = () => { setReloadKey((k) => k + 1); window.dispatchEvent(new Event('herald:nav-counts')); };
  const say = (text, type = 'success') => setNotice({ type, text });
  const setFilter = (key, value) => { setFilters((f) => ({ ...f, [key]: value })); update({ [key]: value }); };
  const branchName = locationId ? (rows[0]?.location?.name || `Branch #${locationId}`) : '';

  /** Simple actions ask for confirmation first; the others open their modal. */
  const onAction = (key, request) => {
    if (DIRECT_ACTIONS[key]) { setConfirming({ key, request }); return; }
    setModal({ key, request });
  };
  /** Runs a confirmed one-click action: the drawer button shows its loading ring until it settles. */
  const runDirect = async (key, request) => {
    const direct = DIRECT_ACTIONS[key];
    if (!direct) return;
    if (busyAction) return;
    setBusyAction(key);
    const started = Date.now();
    try {
      await api.post(`/supply-requests/${request.id}/${direct[0]}`, {});
      // The pressed button runs one lap of its loading ring; let it finish before the notice.
      await new Promise((done) => window.setTimeout(done, Math.max(0, ORBIT_MS - (Date.now() - started))));
      say(`${request.request_number}: ${direct[1]}`);
    } catch (e) {
      await new Promise((done) => window.setTimeout(done, Math.max(0, ORBIT_MS - (Date.now() - started))));
      say(`${request.request_number}: ${firstValidationMessage(e)}`, 'error');
    } finally {
      setBusyAction('');
    }
    refresh();
  };
  const closeModal = () => setModal(null);
  const done = (text) => () => { setModal(null); say(text); refresh(); };

  // "All" = every tab group added up. Derived from the groups, not from meta.tabs.all, so it stays
  // right whether or not the live API already excludes Completed from that total.
  const ALL_GROUPS = ['under_review', 'on_hold', 'scheduled_preparing', 'dispatched', 'discrepancy', 'closed'];
  const allCount = ALL_GROUPS.some((key) => key in tabs)
    ? ALL_GROUPS.reduce((sum, key) => sum + Number(tabs[key] || 0), 0)
    : (tabs.all ?? 0) - (tabs.completed ?? 0);
  const countOf = (key) => (key === 'all' ? allCount : (tabs[key] ?? 0));
  const countText = (key, value) => (remote.data ? <span className={countClass(key, value)}>{formatNumber(value)}</span> : <span className="ui-skeleton w-[16px] h-[12px]" aria-hidden="true" />);
  const isMainTab = (key) => key === 'all' || (key === tab && !overdue);
  const tabButton = ([key, label]) => {
    const TabIcon = TAB_ICONS[key];
    return (
    <button key={key} type="button" role="tab" aria-selected={tab === key && !overdue}
      className={`cat-tab whitespace-nowrap ${tab === key && !overdue ? 'is-on' : ''}`}
      onClick={() => update({ tab: key, overdue: '' })}
    >
      {TabIcon && <TabIcon aria-hidden="true" className="text-[16px] shrink-0" />}{label}{countText(key, countOf(key))}{tabHasNews(key) && <NewsDot news="Something new" className="!mr-0" />}
    </button>
    );
  };
  const overdueButton = (
    <button type="button" role="tab" aria-selected={overdue} key="overdue" className={`cat-tab whitespace-nowrap ${overdue ? 'is-on' : ''}`} onClick={() => update(OVERDUE_TAB.target)}>
      <MdOutlineAccessTime aria-hidden="true" className="text-[16px] shrink-0" />{OVERDUE_TAB.label}{countText('overdue', kpis.overdue ?? 0)}
    </button>
  );

  const isAdmin = role === 'admin';
  const mineTab = tab === 'needs_action' && !overdue && !stage;
  const filtersOn = Object.entries(filters).some(([k, v]) => k !== 'sort' && v !== EMPTY_FILTERS[k]) || Boolean(locationId); // a sort hides nothing
  return (
    <div className="page-container w-full m-[0_auto] px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px]">
      <PageTitle className="mb-[14px]">Supply requests</PageTitle>
      <Notice type={notice.type || 'info'}>{notice.text}</Notice>
      {remote.error && (
        <div className="flex flex-wrap items-start gap-[10px] [&>div]:flex-1">
          <Notice type="error">{`Supply requests could not be loaded. ${remote.error}`}</Notice>
          <button type="button" className={BTN_GHOST} onClick={() => void reload()}>Retry</button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-[6px] pb-[4px] mb-[10px]">
        <div className="flex flex-wrap gap-[6px]" role="tablist" aria-label="Request tabs">
          {TABS.filter(([key]) => isMainTab(key)).map(tabButton)}
          {overdue && overdueButton}
          <button type="button" className="cat-tab" aria-expanded={showAllTabs} onClick={() => setShowAllTabs((v) => !v)}>
            {showAllTabs ? 'Hide' : 'Show all'}{!showAllTabs && TABS.some(([key]) => !isMainTab(key) && tabHasNews(key)) && <NewsDot news="Something new" className="!mr-0" />}
          </button>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-[9px]">
            <button type="button" className={BTN_GHOST} onClick={() => setShowSettings(true)}><FaGear aria-hidden="true" /> Supply settings</button>
          </div>
        )}
      </div>
      <div className={`tabs-collapse ${showAllTabs ? 'is-open mb-[8px]' : '-mt-[8px]'}`}>
        <div className="tabs-collapse-inner flex flex-wrap gap-[6px] p-[4px_6px] -mx-[6px]" role="tablist" aria-label="More request tabs">
          {TABS.filter(([key]) => !isMainTab(key)).map(tabButton)}
          {!overdue && overdueButton}
        </div>
      </div>
      <div className="flex flex-wrap gap-[8px] items-end mb-[12px]">
        <div className="flex-[1_1_240px] min-w-[200px] [&_input]:h-full">
          <BranchCombobox
            label="Search branch"
            placeholder="Search or select branch..."
            className={`${TOOL} w-full`}
            branches={branchOptions}
            value={locationId}
            extra={locationId ? [{ value: '', label: 'All branches' }] : []}
            onChange={(next) => update({ location_id: next })}
          />
        </div>
        <Clearable on={filters.brand_id} onClear={() => setFilter('brand_id', '')} what="brand">
          <select aria-label="Brand" className={`${TOOL}`} value={filters.brand_id} onChange={(e) => setFilter('brand_id', e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Clearable>
        <Clearable on={filters.urgency} onClear={() => setFilter('urgency', '')} what="urgency">
          <select aria-label="Urgency" className={`${TOOL}`} value={filters.urgency} onChange={(e) => setFilter('urgency', e.target.value)}>
            <option value="">All urgency</option><option value="critical">Critical</option><option value="urgent">Urgent</option><option value="normal">Normal</option>
          </select>
        </Clearable>
        <label className="flex items-center gap-[6px] text-muted text-[11.5px]">From <DatePickerField ariaLabel="Requested from" value={filters.from} onChange={(next) => setFilter('from', next)} inputClassName={`${TOOL} w-[150px] min-w-0!`} /></label>
        <label className="flex items-center gap-[6px] text-muted text-[11.5px]">To <DatePickerField ariaLabel="Requested to" value={filters.to} min={filters.from || undefined} onChange={(next) => setFilter('to', next)} inputClassName={`${TOOL} w-[150px] min-w-0!`} /></label>
        <Clearable on={filters.sort !== 'activity'} onClear={() => setFilter('sort', 'activity')} what="sort">
          <select aria-label="Sort" className={`${TOOL}`} value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)}>
            {SORTS.map(([key, label]) => <option key={key} value={key}>Sort: {label}</option>)}
          </select>
        </Clearable>
        {(Object.entries(filters).some(([k, v]) => v !== EMPTY_FILTERS[k]) || locationId) && (
          <button type="button" className={BTN_GHOST} onClick={() => { setFilters(EMPTY_FILTERS); setSearch(''); update({ ...Object.fromEntries(Object.keys(EMPTY_FILTERS).map((k) => [k, ''])), location_id: '' }); }}>Clear filters</button>
        )}
      </div>
      {stage && (
        <div className="mb-[10px]">
          <Chip tone="accent">Stage: {supplyStatusLabel(stage)} <button type="button" aria-label="Clear the stage filter" className="ml-[2px] cursor-pointer [background:none] border-0 text-inherit" onClick={() => update({ stage: '' })}><FaXmark /></button></Chip>
        </div>
      )}
      {locationId && <div className="mb-[10px]"><Chip tone="accent">Branch: {branchName} <button type="button" aria-label="Show every branch" className="ml-[2px] cursor-pointer [background:none] border-0 text-inherit" onClick={() => update({ location_id: '' })}><FaXmark /></button></Chip></div>}

      <section className={`${PANEL} overflow-hidden mb-[16px]`}>
        {remote.error && !remote.data ? (
          <EmptyState label="The list is not available right now." detail="Check the connection, then press Retry above." />
        ) : !rows.length ? (
          (filtersOn
            ? <EmptyState art={filters.search ? 'search' : 'supply'} label={filters.search ? 'No *requests* found' : 'No *requests* match your filters'} detail={filters.search ? 'Check the spelling or clear the search.' : 'Try another branch, brand, urgency or date.'} />
            : stage
              ? <EmptyState art="supply" label={`No requests at *${supplyStatusLabel(stage)}*`} detail="Clear the stage chip to see the whole tab." />
              : <EmptyState art={DONE_TABS.includes(overdue ? 'overdue' : tab) ? 'done' : 'supply'} label={EMPTY[overdue ? 'overdue' : tab]?.[0] || 'No *requests* in this view'} detail={EMPTY[overdue ? 'overdue' : tab]?.[1] || 'Choose another tab.'} />)
        ) : (
          <TableShape {...(waiting ? { label: 'Loading supply requests' } : {})}>
          <div key={waiting ? 'waiting' : `page-${allPage}-${tab}-${page}`} className={waiting ? '' : `supply-page-slide ${pageDir < 0 ? 'animate-cal-slide-from-left' : 'animate-cal-slide-from-right'}`}>
            <div className="overflow-x-auto max-[760px]:hidden">
              <table className="w-full min-w-[1080px] [border-collapse:collapse] [&_th]:p-[11px_14px] [&_th]:text-left [&_th]:text-muted [&_th]:text-[10.5px] [&_th]:font-[800] [&_th]:tracking-[.12em] [&_th]:uppercase [&_th]:[background:var(--surface-subtle)] [&_td]:p-[13px_14px] [&_td]:border-t [&_td]:border-line [&_td]:align-middle">
                {/* Column widths, so the branch column cannot push Items and the dates out of place. */}
                <colgroup>
                  <col className="w-[25%]" />
                  <col className="w-[8%]" />
                  <col className="w-[9%]" />
                  <col className="w-[12%]" />
                  <col className="w-[12%]" />
                  <col />
                  <col className="w-[206px]" />
                </colgroup>
                <thead><tr><th>Branch / request</th><th className="whitespace-nowrap">Items</th><th className="whitespace-nowrap">Urgency</th><th className="whitespace-nowrap">Requested</th><th className="whitespace-nowrap">Target</th><th>Progress</th><th className="!text-right">Next step</th></tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const items = itemsSummary(r);
                    const label = rowActionLabel(role, r);
                    return (
                      <tr key={r.id} onClick={() => setDrawerId(r.id)} className={`cursor-pointer hover:[background:var(--hover)] ${r.needs_my_action ? '[&>td:first-child]:[box-shadow:inset_3px_0_var(--accent-2)]' : ''}`}>
                        <td>
                          <div className="text-text text-[14px] font-[600]"><NewsDot news={newsOf(r)} />{branchLabel(r.location)}</div>
                          <div className="text-muted text-[11.5px] [font-family:ui-monospace,monospace]">{r.request_number}</div>
                        </td>
                        <td><span className="text-text text-[13px] whitespace-nowrap">{items.count} item{items.count === 1 ? '' : 's'}</span></td>
                        <td className="whitespace-nowrap"><UrgencyText urgency={r.urgency} /></td>
                        <td><RequestedCell request={r} /></td>
                        <td><TargetCell request={r} /></td>
                        <td><ProgressCell request={r} mine={mineTab} /></td>
                        <td className="text-right" onClick={(e) => e.stopPropagation()}>
                          <button type="button" className={`${label ? BTN_PRIMARY : BTN_GHOST} ${BTN_STEP}`} onClick={() => setDrawerId(r.id)}>{actionIcon(label)}{label || 'View'}</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul className="hidden max-[760px]:grid m-0 p-0 [list-style:none]">
              {rows.map((r) => {
                const items = itemsSummary(r);
                const label = rowActionLabel(role, r);
                return (
                  <li key={r.id} role="listitem" className={`p-[13px_14px] border-t border-line first:border-t-0 ${r.needs_my_action ? '[box-shadow:inset_3px_0_var(--accent-2)]' : ''}`}>
                    <button type="button" className="w-full text-left [background:none] border-0 p-0 cursor-pointer" onClick={() => setDrawerId(r.id)}>
                      <div className="flex justify-between gap-2">
                        <div className="min-w-0"><div className="text-text text-[14px] font-[720]"><NewsDot news={newsOf(r)} />{branchLabel(r.location)}</div><div className="text-muted text-[11px] [font-family:ui-monospace,monospace]">{r.request_number}</div></div>
                        <UrgencyText urgency={r.urgency} />
                      </div>
                      <div className="mt-[8px]"><ProgressCell request={r} mine={mineTab} /></div>
                      <div className="mt-[6px] flex justify-between gap-2 text-[12px]"><span className="text-muted">{items.count} item{items.count === 1 ? '' : 's'} · {items.first}</span><span className="text-right"><TargetCell request={r} /></span></div>
                    </button>
                    {label && <button type="button" className={`${BTN_PRIMARY} ${BTN_STEP} mt-[9px] !w-full`} onClick={() => setDrawerId(r.id)}>{actionIcon(label)}{label}</button>}
                  </li>
                );
              })}
            </ul>
          </div>
          </TableShape>
        )}
        <div className="p-[0_14px] [&_nav]:text-[13px] [&_nav_button]:text-[13px] [&_nav_span]:text-[13px]">{waiting
          ? <div className="min-h-[58px] flex items-center justify-between border-t border-t-line" aria-hidden="true"><span className="ui-skeleton w-[130px] h-[14px]" /><span className="ui-skeleton w-[170px] h-[32px]" /></div>
          : <Pagination meta={meta} marks={marks} onPage={(p) => { setPageDir(p >= (meta?.current_page || 1) ? 1 : -1); update({ page: String(p) }); }} />}</div>
      </section>

      {openId && (
        <SupplyDrawer requestId={openId} role={role} reloadKey={reloadKey} onClose={closeDrawer} onAction={onAction} onOpenRequest={(id) => setDrawerId(id)} onOpenBranch={openBranch} busyKey={busyAction} preview={readyRows.find((x) => Number(x.id) === Number(openId)) ?? null} />
      )}

      {confirming && (
        <ConfirmActionModal actionKey={confirming.key} request={confirming.request} onClose={() => setConfirming(null)}
          onConfirm={() => { const { key, request } = confirming; setConfirming(null); void runDirect(key, request); }} />
      )}

      {modal && ['return', 'reject', 'cancel'].includes(modal.key) && <ReasonModal kind={modal.key} request={modal.request} onClose={closeModal} onDone={done({ return: 'Returned to the branch for correction.', reject: 'Request rejected.', cancel: 'Request cancelled; reserved stock released.' }[modal.key])} />}
      {modal?.key === 'fulfillment' && <FulfillmentModal request={modal.request} onClose={closeModal} onDone={done('Fulfillment decision saved.')} />}
      {modal?.key === 'restock_date' && <RestockDateModal request={modal.request} onClose={closeModal} onDone={done('Restock date updated. The branch was notified.')} />}
      {modal?.key === 'request_date' && <RequestDateModal request={modal.request} onClose={closeModal} onDone={done('New date sent to Admin.')} />}
      {modal?.key === 'shortage' && <ShortageModal request={modal.request} onClose={closeModal} onDone={done('Shortage reported to Admin.')} />}
      {modal?.key === 'findings' && <FindingsModal request={modal.request} onClose={closeModal} onDone={done('Findings sent to Admin.')} />}
      {modal?.key === 'resolve_discrepancy' && <ResolveDiscrepancyModal request={modal.request} onClose={closeModal} onDone={done('Discrepancy saved.')} />}
      {modal?.key === 'decide_date' && <DateRevisionModal requestId={modal.request.id} onClose={closeModal} onConfirmed={done('Date change decided. Logistics and the branch were notified.')} />}
      {modal?.key === 'dispatch' && <MarkDispatchedModal requestId={modal.request.id} onClose={closeModal} onDispatched={done('Dispatched. The branch was notified.')} />}
      {modal?.key === 'pod' && <MarkDeliveredModal requestId={modal.request.id} onClose={closeModal} onDelivered={done('Proof of delivery saved.')} />}
      {showSettings && <SupplySettingsModal onClose={() => setShowSettings(false)} onDone={() => { setShowSettings(false); say('Supply settings saved.'); }} />}
    </div>
  );
}
