// Applicants › Franchisees, › Archive and › Application Detail: their filters, their tables, and the records as cards or a list.
// The look: User management (archive) and Branches (records). The page fetches; these only draw.
import React, { useState } from 'react';
import { FaCalendarCheck, FaCalendarXmark, FaChevronDown, FaChevronRight, FaClockRotateLeft, FaGrip, FaListUl, FaMagnifyingGlass, FaStore, FaUserTie } from 'react-icons/fa6';
import { formatDate, titleCase } from '../../lib/format';
import { RECORD_FOLDERS, paidLabel } from '../../lib/recordFolders';
import { brandOf } from '../branches/brands';
import { BrandTile } from '../branches/BranchViews';
import Clearable, { ClearButton } from '../Clearable';
import ChartDates from '../dashboard/ChartDates';
import { FILTER_BOX, FILTER_INPUT } from '../inquiries/constants';
import ProfileIcon from '../ProfileIcon';
import RecordCode from '../RecordCode';
import { ROW_BUTTON, StageBar, StatusPill } from '../redesign/ui';
import RowMenu from '../RowMenu';

/* ---------------------------------------------------------------- filters: one row, for the three pages */
const BASIS = [['applied', 'Date applied'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['updated', 'Last updated']];

/** `places`: the Franchisees page, which filters by branch location and always by its approval date. */
export function RecordFilters({ places, search, onSearch, filters, onFilters, brands, sales, mine, exporting, onExport }) {
  const [preset, setPreset] = useState('custom');
  const set = (changes) => onFilters({ ...filters, ...changes });
  const dated = Boolean(filters.from || filters.to);
  const pick = (key, label, options, empty = '') => (
    <label className={`${FILTER_BOX} px-[6px]!`}>
      <Clearable on={filters[key] && filters[key] !== empty} onClear={() => set({ [key]: empty })} what={label.toLowerCase()}>
        <select aria-label={label} value={filters[key]} onChange={(event) => set({ [key]: event.target.value })} className={`${FILTER_INPUT} min-h-[36px] cursor-pointer`}>{options}</select>
      </Clearable>
    </label>
  );
  return (
    <div className="flex flex-wrap gap-2">
      <label className={`flex-[1_1_240px] ${FILTER_BOX}`}><FaMagnifyingGlass aria-hidden="true" />
        <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder={places ? 'Search by business, owner, ID, email or phone' : 'Search by name, ID, email or phone'} aria-label={places ? 'Search franchisees' : 'Search applicants'} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none placeholder:text-placeholder" />
        <ClearButton show={search} onClear={() => onSearch('')} what="search" />
      </label>
      <ChartDates title="the records" anyDate value={dated ? { from: filters.from, to: filters.to, preset } : null} className="min-h-[40px]! rounded-[10px]! border-input-line! bg-input-bg"
        onChange={(range) => { setPreset(range?.preset ?? 'custom'); set(range ? { from: range.from, to: range.to } : { from: '', to: '', date_basis: 'applied' }); }} />
      {/* Which date the range is about: only matters once there is a range. */}
      {dated && !places && pick('date_basis', 'Date basis', BASIS.map(([key, label]) => <option key={key} value={key}>{label}</option>), 'applied')}
      {pick('brand_id', 'Brand', <><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</>)}
      {places && pick('city', 'Location', <><option value="">All locations</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</>)}
      {pick('assigned_sales_user_id', 'Assigned Sales', <><option value="">All Sales</option>{mine && <option value={mine}>Assigned to me</option>}{sales.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}<option value="unassigned">Unassigned</option></>)}
      <RowMenu label={exporting ? 'Exporting…' : 'Export'} name="these records" className={`${ROW_BUTTON} min-h-[40px]! text-[12.5px]!`} items={[{ label: 'Spreadsheet (CSV)', run: () => onExport('csv') }, { label: 'PDF', run: () => onExport('pdf') }]} />
    </div>
  );
}

/* ---------------------------------------------------------------- franchisees */
const FRANCHISEE_COLS = 'grid-cols-[minmax(290px,2.5fr)_minmax(190px,1.6fr)_minmax(130px,1.1fr)_minmax(110px,.9fr)_minmax(104px,.8fr)_24px]';
const branchPlaces = (f) => (f.locations || []).filter(Boolean).map((l) => l.city || l.province || l.name).filter(Boolean);

export function FranchiseeTable({ rows, onOpen, onCreateAccount }) {
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="Franchisees" className="min-w-[960px]">
        <div role="row" className={`grid ${FRANCHISEE_COLS} gap-x-5 items-center px-5 min-h-[40px] border-b border-line bg-panel-2 text-[11.5px] font-bold uppercase tracking-[.06em] text-muted`}>
          {['Business', 'Owner', 'Location', 'Sales', 'Approved'].map((head) => <span key={head} role="columnheader">{head}</span>)}<span />
        </div>
        {rows.map((f) => {
          const owner = f.applicant || {};
          const places = branchPlaces(f);
          const open = () => onOpen(f.applicant_id);
          return (
            <div key={f.applicant_id ?? f.id} role="row" tabIndex={0} data-enter="" aria-label={`Open ${f.business_name}`} onClick={open}
              onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); open(); } }}
              className={`ui-focus group grid ${FRANCHISEE_COLS} gap-x-5 items-center px-5 min-h-[66px] py-[9px] border-b border-line last:border-b-0 text-[13.5px] text-text cursor-pointer transition-colors duration-150 hover:bg-hover`}>
              <span role="cell" className="flex items-center gap-[13px] min-w-0">
                <span className="flex-none transition-transform duration-200 ease-out group-hover:scale-[1.08]">{logoOf({ brand: owner.preferred_brand?.name }, 'w-[46px] h-[34px]')}</span>
                <span className="flex flex-col gap-[2px] min-w-0">
                  <b title={f.business_name} className="text-[14.5px] font-semibold truncate">{f.business_name}</b>
                  <span className="flex items-center gap-[10px] text-[11.5px]" onClick={(event) => { if (event.target.closest('button')) event.stopPropagation(); }}>
                    <RecordCode code={owner.applicant_code} label="Applicant ID" />
                    {f.franchise_status && f.franchise_status !== 'active' && <span className="text-warning-text">{titleCase(String(f.franchise_status).replaceAll('_', ' '))}</span>}
                  </span>
                </span>
              </span>
              <span role="cell" className="flex flex-col items-start gap-[1px] min-w-0">
                <span className="max-w-full truncate">{owner.full_name || '—'}</span>
                <span className="max-w-full text-[12.5px] text-muted truncate">{owner.email || 'No email'}</span>
                {!f.has_portal_account && onCreateAccount && <button type="button" className="ui-focus mt-[2px] p-0 border-0 bg-transparent text-[12.5px] font-medium text-accent-text cursor-pointer hover:underline" onClick={(event) => { event.stopPropagation(); onCreateAccount(f); }}>Create account</button>}
              </span>
              <span role="cell" title={places.join(', ') || undefined} className="text-text-secondary truncate">{places[0] || '—'}{places.length > 1 && <span className="text-muted"> +{places.length - 1}</span>}</span>
              <span role="cell" className="text-text-secondary truncate">{f.assigned_sales?.full_name || 'Unassigned'}</span>
              <span role="cell" className="text-text-secondary">{f.approval_date ? formatDate(f.approval_date) : '—'}</span>
              <FaChevronRight aria-hidden="true" className="justify-self-end text-[11px] text-muted transition-transform duration-200 group-hover:translate-x-[3px] group-hover:text-text" />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- archive */
const ARCHIVE_COLS = 'grid-cols-[minmax(250px,2.6fr)_minmax(104px,.9fr)_minmax(78px,.7fr)_minmax(98px,.8fr)_minmax(98px,.9fr)_minmax(168px,1.3fr)_62px]';

export function ArchiveTable({ rows, onOpen, waiting }) {
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  return (
    <div role="table" aria-label="Archived applicants" className="min-w-[1000px]">
      <div role="row" className={`grid ${ARCHIVE_COLS} gap-x-4 items-center px-5 min-h-[46px] border-b border-line bg-panel-2 text-[11.5px] font-bold uppercase tracking-[.06em] text-muted`}>
        {['Applicant', 'Phone', 'Brand', 'Applied', 'Sales', 'Status'].map((head) => <span key={head} role="columnheader">{head}</span>)}
        <span role="columnheader" className="text-right">Action</span>
      </div>
      {rows.map((a) => {
        const shown = open.has(a.id);
        const note = [a.archived_at && `Archived ${formatDate(a.archived_at)}.`, a.archive_reason].filter(Boolean).join(' ');
        return (
          <div key={a.id} data-enter="" className="border-b border-line last:border-b-0 transition-colors hover:bg-hover">
            <div role="row" className={`grid ${ARCHIVE_COLS} gap-x-4 items-center px-5 py-[12px] text-[13.5px] text-text`}>
              <span role="cell" className="flex items-center gap-[13px] min-w-0">
                <ProfileIcon size={36} />
                <span className="flex flex-col gap-[2px] min-w-0">
                  <span className="text-[15px] font-bold truncate">{a.full_name}</span>
                  <span className="text-[12.5px] text-muted truncate">{a.email || 'No email'}</span>
                  <span className="text-[11.5px]"><RecordCode code={a.applicant_code} label="Applicant ID" /></span>
                </span>
              </span>
              <span role="cell" className="tabular-nums">{a.phone || '—'}</span>
              <span role="cell">{a.preferred_brand?.name || '—'}</span>
              <span role="cell">{formatDate(a.application_date)}</span>
              <span role="cell" className="truncate">{a.assigned_sales?.full_name || 'Unassigned'}</span>
              <span role="cell" className="flex flex-wrap items-center gap-x-[10px] gap-y-[4px] min-w-0">
                <StatusPill tone={waiting ? '' : String(a.status).replaceAll('_', '-')} blank={waiting}>{titleCase(a.status_label || a.status || 'archived')}</StatusPill>
                {note && (
                  <button type="button" aria-expanded={shown} onClick={() => toggle(a.id)} className="ui-focus inline-flex items-center gap-[5px] min-h-[26px] p-0 border-0 bg-transparent text-[12px] text-muted cursor-pointer transition-colors hover:text-text">
                    Note<FaChevronDown aria-hidden="true" className={`text-[9px] transition-transform duration-300 ${shown ? 'rotate-180' : ''}`} />
                  </button>
                )}
              </span>
              <span role="cell" className="text-right"><button type="button" className={ROW_BUTTON} title="Open in Admin settings" aria-label={`View ${a.full_name} in Admin settings`} onClick={() => onOpen(a.id)}>View</button></span>
            </div>
            {note && <div className={`fc-step ${shown ? 'is-open' : ''}`}><div aria-hidden={!shown}><p className="m-0 pl-[69px] pr-5 pb-[14px] text-[13px] leading-[1.55] text-text-secondary">{note}</p></div></div>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- application detail */
/** A small group of choices, one on. */
function Choices({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="inline-flex flex-wrap gap-[2px] p-[2px] border border-line rounded-[9px]">
      {options.map(({ key, text, Icon, count }) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={`ui-focus inline-flex items-center gap-[6px] min-h-[28px] px-[10px] border-0 rounded-[7px] text-[12.5px] font-medium cursor-pointer transition-[background-color,color,transform] duration-150 active:scale-[.97] ${value === key ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:bg-hover hover:text-text'}`}>
          {Icon && <Icon aria-hidden="true" className="text-[11px]" />}{text}{count !== undefined && <span className="font-normal text-muted tabular-nums">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function RecordTools({ folder, counts, onFolder, view, onView }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-[9px_14px] border-b border-line">
      <Choices label="Records" value={folder} onChange={onFolder} options={RECORD_FOLDERS.map((f) => ({ key: f.key, text: f.label, count: counts?.[f.key] }))} />
      <Choices label="Layout" value={view} onChange={onView} options={[{ key: 'grid', text: 'Grid', Icon: FaGrip }, { key: 'list', text: 'List', Icon: FaListUl }]} />
    </div>
  );
}

const TONE = { active: 'text-accent-text', approved: 'text-success-text', rejected: 'text-danger-text' };
/** The stage or status as coloured words: no border, no background. */
const Status = ({ folder, row, className = 'text-[13px]' }) => <span className={`${TONE[folder]} ${className} font-medium`}>{row.status_label}</span>;
const stepBar = (folder, row) => folder === 'active' && row.step && <span data-sk-block="" title={`Step ${row.step} of ${row.step_total}`} className="block"><StageBar index={row.step - 1} total={row.step_total} height={3} /></span>;
const payments = (row) => (Number(row.payments_required) ? paidLabel(row) : null);
const placeOf = (row) => row.business_name || row.location || null;
const logoOf = (row, className) => <BrandTile brand={brandOf(row.brand)} label={row.brand || 'No brand'} className={className} />;
const Meta = ({ Icon, children, title }) => <span title={title} className="flex items-center gap-[8px] min-w-0 text-[12.5px] text-text-secondary"><Icon aria-hidden="true" className="flex-none text-[11px] text-muted" /><span className="truncate">{children}</span></span>;
function when(folder, row) {
  if (folder === 'approved') return [FaCalendarCheck, row.approved_at ? `Approved ${formatDate(row.approved_at)}` : 'Approved'];
  if (folder === 'rejected') return [FaCalendarXmark, row.rejected_at ? `Rejected ${formatDate(row.rejected_at)}` : 'Date not recorded'];
  return [FaClockRotateLeft, row.updated_at ? `Updated ${formatDate(row.updated_at)}` : 'Not updated yet'];
}

/** A record as a card. It grows a little under the pointer. */
function RecordCard({ folder, row, onOpen }) {
  const [WhenIcon, date] = when(folder, row);
  return (
    <button type="button" role="listitem" data-enter="" data-sk-open="" title={`Open ${row.full_name}`} onClick={() => onOpen(row.id)}
      className="ui-focus group relative flex flex-col gap-[12px] h-full min-w-0 p-[15px] text-left rounded-[13px] border border-line bg-panel-2 cursor-pointer transition-[transform,border-color,background-color,box-shadow] duration-200 ease-out hover:z-[1] hover:scale-[1.025] hover:border-line-strong hover:bg-raised hover:shadow-lg motion-reduce:hover:scale-100">
      <span className="flex items-start gap-3">
        <span className="flex-1 min-w-0 flex flex-col gap-[2px]">
          <strong className="text-[15px] font-semibold leading-[1.3] text-text truncate">{row.full_name}</strong>
          <span className="text-[11.5px]"><RecordCode code={row.applicant_code} label="Applicant ID" copyable={false} /></span>
        </span>
        {logoOf(row, 'w-[50px] h-[36px]')}
      </span>
      <span className="flex flex-col gap-[7px]"><Status folder={folder} row={row} />{stepBar(folder, row)}</span>
      <span className="flex flex-col gap-[6px] mt-auto">
        {folder === 'rejected' ? <span title={row.rejection_remarks || undefined} className="text-[12.5px] leading-[1.45] text-text-secondary line-clamp-2">{row.rejection_remarks || 'No remarks recorded'}</span>
          : placeOf(row) && <Meta Icon={FaStore} title={placeOf(row)}>{placeOf(row)}</Meta>}
        <Meta Icon={FaUserTie} title="Assigned Sales">{row.assigned_sales?.full_name || 'Unassigned'}</Meta>
        <Meta Icon={WhenIcon}>{date}</Meta>
      </span>
    </button>
  );
}
export const RecordGrid = ({ folder, rows, onOpen }) => (
  <div role="list" className="grid gap-[12px] p-[14px] grid-cols-[repeat(auto-fill,minmax(min(225px,100%),1fr))]">{rows.map((row) => <RecordCard key={row.id} folder={folder} row={row} onOpen={onOpen} />)}</div>
);

const LIST_COLS = 'grid-cols-[minmax(230px,2.1fr)_minmax(150px,1.2fr)_minmax(190px,1.7fr)_minmax(110px,1fr)_minmax(120px,1fr)_24px]';
export function RecordTable({ folder, rows, onOpen }) {
  const heads = ['Applicant', 'Applicant ID', folder === 'rejected' ? 'Remarks' : folder === 'approved' ? 'Status' : 'Stage', 'Sales', folder === 'approved' ? 'Approved' : folder === 'rejected' ? 'Rejected' : 'Updated'];
  const dateOf = (row) => ({ approved: row.approved_at, rejected: row.rejected_at }[folder] ?? row.updated_at);
  return (
    <div className="overflow-x-auto">
      <div role="table" aria-label="Application records" className="min-w-[960px]">
        <div role="row" className={`grid ${LIST_COLS} gap-x-5 items-center px-5 min-h-[40px] border-b border-line bg-panel-2 text-[11.5px] font-bold uppercase tracking-[.06em] text-muted`}>
          {heads.map((head) => <span key={head} role="columnheader">{head}</span>)}<span />
        </div>
        {rows.map((row) => (
          <div key={row.id} role="row" tabIndex={0} data-enter="" aria-label={`Open ${row.full_name}`} onClick={() => onOpen(row.id)}
            onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen(row.id); } }}
            className={`ui-focus group grid ${LIST_COLS} gap-x-5 items-center px-5 min-h-[62px] py-[8px] border-b border-line last:border-b-0 text-[13.5px] text-text cursor-pointer transition-colors duration-150 hover:bg-hover`}>
            <span role="cell" className="flex items-center gap-[12px] min-w-0">
              <span className="flex-none transition-transform duration-200 ease-out group-hover:scale-[1.08]">{logoOf(row, 'w-[46px] h-[34px]')}</span>
              <span className="flex flex-col gap-[1px] min-w-0"><b className="text-[14.5px] font-semibold truncate">{row.full_name}</b><span className="text-[12.5px] text-muted truncate">{placeOf(row) || row.email || 'No email'}</span></span>
            </span>
            <span role="cell" onClick={(event) => { if (event.target.closest('button')) event.stopPropagation(); }}><RecordCode code={row.applicant_code} label="Applicant ID" /></span>
            <span role="cell" className="flex flex-col gap-[6px] min-w-0 pr-[10px]">
              {folder === 'rejected' ? <span title={row.rejection_remarks || undefined} className="text-[13px] leading-[1.4] text-text-secondary line-clamp-2">{row.rejection_remarks || 'No remarks recorded'}</span> : <Status folder={folder} row={row} />}
              {stepBar(folder, row)}
              {folder !== 'rejected' && payments(row) && <span className="text-[12px] text-muted">Payments: {payments(row)}</span>}
            </span>
            <span role="cell" className="text-text-secondary truncate">{row.assigned_sales?.full_name || 'Unassigned'}</span>
            <span role="cell" className="text-text-secondary" title={folder === 'rejected' && row.rejected_by ? `By ${row.rejected_by}` : undefined}>{dateOf(row) ? formatDate(dateOf(row)) : '—'}</span>
            <FaChevronRight aria-hidden="true" className="justify-self-end text-[11px] text-muted transition-transform duration-200 group-hover:translate-x-[3px] group-hover:text-text" />
          </div>
        ))}
      </div>
    </div>
  );
}
