// Marketing · Lead History: what this user entered, endorsed and archived. Three lists, one search and one concept filter.
import React, { useEffect, useState } from 'react';
import { FaMagnifyingGlass } from 'react-icons/fa6';
import { Pager, useDebounced } from '../components/redesign/ui';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import { titleCase } from '../lib/format';
import { SkeletonShape } from '../components/SkeletonView';
import { HISTORY } from '../lib/skeletonSamples';

const PER_PAGE = 10;
// The server stores Manila times: shown in Manila whatever the viewer's machine says.
const part = (options) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', ...options });
const when = (value) => {
  const date = new Date(value ?? NaN);
  if (Number.isNaN(date.getTime())) return '—';
  return `${part({ month: 'short', day: '2-digit', year: 'numeric' }).format(date)} · ${part({ hour: 'numeric', minute: '2-digit' }).format(date)}`;
};
const nameOf = (row) => [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || row.lead_name || '—';

const NAME = ['Name', (row) => <span className="text-text font-[550]">{nameOf(row)}</span>];
const SOURCE = ['Source', (row) => (row.source ? titleCase(row.source) : '—')];
const CONCEPT = ['Concept', (row) => row.preferred_brand?.name ?? row.concept ?? '—'];
const TABS = [
  {
    key: 'input', label: 'Input Leads', path: '/inquiries', params: { encoded_by_me: 1 }, empty: 'No leads entered yet.',
    columns: [NAME, ['Encoded by', (row) => (
      <span className="grid gap-[3px]">
        <span className="text-text">{row.encoded_by?.full_name || 'System'}</span>
        {row.encoded_by?.user_code && <span className="font-mono text-[12px] text-muted">{row.encoded_by.user_code}</span>}
      </span>
    )], SOURCE, CONCEPT, ['Date & time entered', (row) => when(row.created_at)]],
  },
  {
    key: 'endorsed', label: 'Endorse History', path: '/inquiries/endorsement-history', params: {}, empty: 'No leads endorsed yet.',
    columns: [NAME, SOURCE, CONCEPT, ['Date & time endorsed', (row) => when(row.endorsed_at)]],
  },
  {
    key: 'archive', label: 'Archive', path: '/inquiries', params: { archived: 1 }, empty: 'No archived leads.',
    columns: [NAME, SOURCE, CONCEPT, ['Date & time archived', (row) => when(row.archived_at)]],
  },
];

/** One list, page by page from the server. A new search or concept starts it on its first page. */
function useLeads({ path, params }, search, brand) {
  const filter = `${search}|${brand}`;
  const [at, setAt] = useState({ filter, page: 1 });
  const page = at.filter === filter ? at.page : 1;
  const list = useRemote(async () => {
    const result = await api.get(path, { ...params, page, per_page: PER_PAGE, search, brand_id: brand || undefined });
    return { rows: result.data || [], meta: result.meta };
  }, [page, search, brand]);
  return { ...list, page, total: Number(list.data?.meta?.total ?? 0), pages: Number(list.data?.meta?.last_page || 1), setPage: (next) => setAt({ filter, page: next }) };
}

export default function InquiryHistory() {
  const [tab, setTab] = useState('input');
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [brand, setBrand] = useState('');
  const [brands, setBrands] = useState([]);
  useEffect(() => { api.get('/brands').then((r) => setBrands(Array.isArray(r.data) ? r.data : [])).catch(() => {}); }, []);
  // All three are read, so every tab shows its number.
  const lists = { input: useLeads(TABS[0], search, brand), endorsed: useLeads(TABS[1], search, brand), archive: useLeads(TABS[2], search, brand) };
  const view = TABS.find((t) => t.key === tab);
  const list = lists[tab];
  const rows = list.loading ? HISTORY : list.data?.rows ?? [];
  const filtered = Boolean(search || brand);
  const control = 'h-[42px] rounded-full border border-line-strong bg-surface-subtle text-text text-[13.5px]';

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[24px] pb-[24px] flex flex-col gap-[22px]">
      <header className="grid gap-[7px]">
        <h1 className="m-0 text-text text-[26px] font-[700] leading-tight tracking-[-.01em]">Lead History</h1>
        <p className="m-0 text-text-secondary text-[14px]">Audit trail of entered, endorsed, and archived franchise leads.</p>
      </header>

      <div className="flex flex-wrap items-center gap-[12px]">
        <div role="tablist" aria-label="Lead history" className="flex flex-wrap gap-[4px] p-[4px] rounded-[24px] border border-line-strong bg-surface-subtle">
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`h-[34px] px-[16px] rounded-full border-0 text-[13.5px] font-[600] whitespace-nowrap cursor-pointer transition-colors ${tab === t.key ? 'bg-primary text-white' : 'bg-transparent text-text-secondary hover:text-text'}`}>
              {t.label}{lists[t.key].data ? ` (${lists[t.key].total})` : ''}
            </button>
          ))}
        </div>
        <div className="ml-auto max-[760px]:ml-0 max-[760px]:w-full flex items-center gap-[10px] min-w-0">
          <label className="relative flex-1 min-w-0 min-[761px]:w-[340px]">
            <FaMagnifyingGlass aria-hidden="true" className="absolute left-[16px] top-1/2 -translate-y-1/2 text-muted text-[13px]" />
            <input type="search" value={text} onChange={(event) => setText(event.target.value)} aria-label="Search the history" placeholder="Search name, ID, source, concept…" className={`${control} w-full pl-[42px]! pr-[16px]!`} />
          </label>
          <select value={brand} onChange={(event) => setBrand(event.target.value)} aria-label="Filter by concept" className={`${control} flex-none w-auto pl-[16px]! pr-[34px]! font-[600] cursor-pointer`}>
            <option value="">All concepts</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      </div>

      <section role="tabpanel" aria-label={view.label} className="border border-line-strong rounded-[14px] bg-panel overflow-hidden">
        <SkeletonShape when={list.loading} label="Loading the list">
          {list.error && !list.loading ? <p role="alert" className="m-0 p-[28px_18px] text-[#f87171] text-[14px]">{list.error}</p>
            : !rows.length ? <p className="m-0 p-[44px_18px] text-center text-muted text-[14px]">{filtered ? 'No lead matches your search.' : view.empty}</p> : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] border-collapse table-fixed">
                    <thead className="static!">
                      <tr>{view.columns.map(([title]) => <th key={title} scope="col" className="h-[52px] px-[18px]! text-left! text-text-secondary! text-[12.5px]! font-[650]! uppercase tracking-[.04em]! border-b border-line-strong">{title}</th>)}</tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id} className="border-b border-line last:border-b-0">
                          {view.columns.map(([title, cell]) => <td key={title} className="h-[64px] px-[18px]! py-[10px]! align-middle! text-text-secondary! text-[14px]! [overflow-wrap:anywhere]">{cell(row)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager label="leads" paged={{ page: list.page, pages: list.pages, total: list.loading ? rows.length : list.total, perPage: PER_PAGE, setPage: list.setPage }} />
              </>
            )}
        </SkeletonShape>
      </section>
    </div>
  );
}
