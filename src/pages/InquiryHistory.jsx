// Marketing · Lead History: what this user entered, endorsed and archived. Three lists, one search and one concept filter.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FaMagnifyingGlass } from 'react-icons/fa6';
import { Pager, useDebounced } from '../components/redesign/ui';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import { titleCase } from '../lib/format';
import { SkeletonShape } from '../components/SkeletonView';
import { HISTORY } from '../lib/skeletonSamples';
import { FILTER_BOX, FILTER_INPUT } from '../components/inquiries/constants';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';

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
    key: 'input', label: 'Input Leads', path: '/inquiries', params: { encoded_by_me: 1 }, empty: ['No *leads* entered yet', 'Leads you add from a walk-in or a call are listed here.'],
    columns: [NAME, ['Encoded by', (row) => (
      <span className="grid gap-[3px]">
        <span className="text-text">{row.encoded_by?.full_name || 'System'}</span>
        {row.encoded_by?.user_code && <span className="font-mono text-[12px] text-muted">{row.encoded_by.user_code}</span>}
      </span>
    )], SOURCE, CONCEPT, ['Date & time entered', (row) => when(row.created_at)]],
  },
  {
    key: 'endorsed', label: 'Endorse History', path: '/inquiries/endorsement-history', params: {}, empty: ['No *endorsed leads* yet', 'Leads sent to Admin are listed here.'],
    columns: [NAME, SOURCE, CONCEPT, ['Date & time endorsed', (row) => when(row.endorsed_at)]],
  },
  {
    key: 'archive', label: 'Archive', path: '/inquiries', params: { archived: 1 }, empty: ['No *archived leads*', 'Leads that are archived are kept here.'],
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
  // The highlight slides to the picked tab, and the list comes in from the side it is on.
  const tabs = useRef(null);
  const [pill, setPill] = useState(null);
  const [side, setSide] = useState(0);
  useLayoutEffect(() => {
    const place = () => { const on = tabs.current?.querySelector('[aria-selected="true"]'); if (on) setPill({ left: on.offsetLeft, top: on.offsetTop, width: on.offsetWidth }); };
    place();
    const seen = new ResizeObserver(place);
    tabs.current?.querySelectorAll('button').forEach((b) => seen.observe(b));
    return () => seen.disconnect();
  }, [tab]);
  const open = (key) => {
    const at = (k) => TABS.findIndex((t) => t.key === k);
    setSide(Math.sign(at(key) - at(tab)));
    setTab(key);
  };

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[24px] pb-[24px] flex flex-col gap-[22px]">
      <header className="grid gap-[7px]">
        <h1 className="m-0 text-text text-[26px] font-[700] leading-tight tracking-[-.01em]">Lead History</h1>
        <p className="m-0 text-text-secondary text-[14px]">Audit trail of entered, endorsed, and archived franchise leads.</p>
      </header>

      <div className="flex flex-wrap items-center gap-[12px]">
        <div ref={tabs} role="tablist" aria-label="Lead history" className="relative flex flex-wrap gap-[4px] p-[4px] rounded-[24px] border border-line-strong bg-surface-subtle">
          {pill && <span aria-hidden="true" className="absolute h-[34px] rounded-full bg-primary transition-[left,top,width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none" style={pill} />}
          {TABS.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => open(t.key)}
              className={`relative h-[34px] px-[16px] rounded-full border-0 bg-transparent text-[13.5px] font-[600] whitespace-nowrap cursor-pointer transition-colors duration-300 ${tab === t.key ? 'text-white' : 'text-text-secondary hover:text-text'}`}>
              {t.label}{lists[t.key].data ? ` (${lists[t.key].total})` : ''}
            </button>
          ))}
        </div>
        <div className="ml-auto max-[760px]:ml-0 max-[760px]:w-full flex items-center gap-[10px] min-w-0">
          <label className={`flex-1 min-w-0 min-[761px]:w-[340px] ${FILTER_BOX}`}><FaMagnifyingGlass aria-hidden="true" />
            <input value={text} onChange={(event) => setText(event.target.value)} aria-label="Search the history" placeholder="Search name, ID, source, concept" className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none placeholder:text-placeholder" />
            <ClearButton show={text} onClear={() => setText('')} what="search" />
          </label>
          <label className={FILTER_BOX}>Concept
            <select value={brand} onChange={(event) => setBrand(event.target.value)} className={FILTER_INPUT}>
              <option value="">All concepts</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <ClearButton show={brand} onClear={() => setBrand('')} what="concept" />
          </label>
        </div>
      </div>

      <section key={tab} role="tabpanel" aria-label={view.label} style={{ '--from': `${side * 28}px` }} className="[animation:tab-in_.32s_cubic-bezier(.2,.8,.2,1)_backwards] motion-reduce:[animation:none] border border-line-strong rounded-[14px] bg-panel overflow-hidden">
        <SkeletonShape when={list.loading} label="Loading the list">
          {list.error && !list.loading ? <p role="alert" className="m-0 p-[28px_18px] text-[#f87171] text-[14px]">{list.error}</p>
            : !rows.length ? <EmptyArt art={search ? 'search' : 'people'} title={search ? 'No *leads* found' : filtered ? 'No *leads* for this concept' : view.empty[0]} text={search ? 'Check the spelling or try another name.' : filtered ? 'Choose another concept to see more.' : view.empty[1]} /> : (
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
