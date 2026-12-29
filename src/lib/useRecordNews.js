import { useState } from 'react';
import { api } from './api';

/**
 * The blue dot beside a name: `row.news` says what changed since this user last opened the record.
 * `newsOf(row)` is what to show; `see(row)` when the record is opened: its dot goes away at once.
 */
export default function useRecordNews(type, source, reload) {
  const [opened, setOpened] = useState({}); // { id: the list it was opened in }: a newer list decides again
  const newsOf = (row) => (row && opened[row.id] !== source ? row.news || null : null);
  const see = (row) => {
    if (!newsOf(row)) return;
    setOpened((o) => ({ ...o, [row.id]: source }));
    markNewsSeen(type, row.id).then(() => reload?.({ silent: true })).catch(() => {});
  };
  return { newsOf, see };
}

export const markNewsSeen = (type, id) => api.post('/notifications/news-seen', { record_type: type, record_id: Number(id) })
  .then((response) => { window.dispatchEvent(new Event('herald:notifications-updated')); return response; }); // the bell and the sidebar follow

/** Pages (10 a page by default) that hold a row with a dot, for the numbers of the Pager. */
export const newsPages = (rows, newsOf, perPage = 10) => [...new Set(rows.flatMap((r, i) => (newsOf(r) ? [Math.floor(i / perPage) + 1] : [])))];
